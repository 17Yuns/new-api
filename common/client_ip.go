package common

import (
	"errors"
	"net"
	"net/http"
	"net/netip"
	"strings"

	"github.com/gin-gonic/gin"
)

const ClientIPContextKey = "resolved_client_ip"

var cloudflareProxyPrefixes = mustParsePrefixes([]string{
	// Cloudflare IPv4 ranges (https://www.cloudflare.com/ips-v4/)
	"173.245.48.0/20",
	"103.21.244.0/22",
	"103.22.200.0/22",
	"103.31.4.0/22",
	"141.101.64.0/18",
	"108.162.192.0/18",
	"190.93.240.0/20",
	"188.114.96.0/20",
	"197.234.240.0/22",
	"198.41.128.0/17",
	"162.158.0.0/15",
	"104.16.0.0/13",
	"104.24.0.0/14",
	"172.64.0.0/13",
	"131.0.72.0/22",
	// Cloudflare IPv6 ranges (https://www.cloudflare.com/ips-v6/)
	"2400:cb00::/32",
	"2606:4700::/32",
	"2803:f800::/32",
	"2405:b500::/32",
	"2405:8100::/32",
	"2a06:98c0::/29",
	"2c0f:f248::/32",
})

func mustParsePrefixes(raw []string) []netip.Prefix {
	prefixes := make([]netip.Prefix, 0, len(raw))
	for _, entry := range raw {
		prefixes = append(prefixes, netip.MustParsePrefix(entry))
	}
	return prefixes
}

// ResolveTrustedPlatform parses TRUSTED_PLATFORM into an authoritative client IP
// header name. Empty disables platform override.
func ResolveTrustedPlatform(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", nil
	}
	switch strings.ToLower(trimmed) {
	case "cloudflare":
		return "CF-Connecting-IP", nil
	case "edgeone":
		return "EO-Connecting-IP", nil
	case "aliyun", "alicloud":
		return "Ali-CDN-Real-IP", nil
	case "fly", "flyio":
		return "Fly-Client-IP", nil
	case "google", "appengine":
		return "X-Appengine-Remote-Addr", nil
	case "akamai":
		return "True-Client-IP", nil
	}
	for _, r := range trimmed {
		if !((r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_') {
			return "", errors.New("invalid TRUSTED_PLATFORM header name")
		}
	}
	return http.CanonicalHeaderKey(trimmed), nil
}

func parseTrustedProxyPrefixes(entries []string) ([]netip.Prefix, error) {
	if len(entries) == 0 {
		return nil, nil
	}
	prefixes := make([]netip.Prefix, 0, len(entries))
	for _, entry := range entries {
		trimmed := strings.TrimSpace(entry)
		if trimmed == "" {
			continue
		}
		if strings.Contains(trimmed, "/") {
			prefix, err := netip.ParsePrefix(trimmed)
			if err != nil {
				return nil, err
			}
			prefixes = append(prefixes, prefix)
			continue
		}
		addr, err := netip.ParseAddr(trimmed)
		if err != nil {
			return nil, err
		}
		addr = addr.Unmap()
		prefixes = append(prefixes, netip.PrefixFrom(addr, addr.BitLen()))
	}
	return prefixes, nil
}

func clientIPMiddleware(trustedProxies []netip.Prefix, trustedPlatformHeader string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.Request != nil {
			if ip := ResolveClientIP(c.Request, trustedProxies, trustedPlatformHeader); ip != "" {
				c.Set(ClientIPContextKey, ip)
			}
		}
		c.Next()
	}
}

// ClientIP returns the resolved client IP for the request. When the engine was
// configured with ConfigureTrustedProxies, it returns the ingress-resolved IP;
// otherwise it normalizes Gin's ClientIP.
func ClientIP(c *gin.Context) string {
	if c == nil || c.Request == nil {
		return ""
	}
	if cached := c.GetString(ClientIPContextKey); cached != "" {
		return cached
	}
	return normalizeIPToken(c.ClientIP())
}

// ResolveClientIP extracts an accurate, spoof-resistant client IP from req
// using the configured trusted proxies and optional trusted platform header.
func ResolveClientIP(req *http.Request, trustedProxies []netip.Prefix, trustedPlatformHeader string) string {
	if req == nil {
		return ""
	}
	peerAddr, hasPeer := parseIPAddr(req.RemoteAddr)

	if !hasPeer {
		return ""
	}

	// TRUSTED_PROXIES=none disables all forwarded headers.
	if len(trustedProxies) == 0 {
		return peerAddr.String()
	}

	if trustedPlatformHeader != "" {
		if addr, ok := parseSingleHeaderIP(req.Header, trustedPlatformHeader); ok {
			return addr.String()
		}
	}

	if !matchesAnyPrefix(peerAddr, trustedProxies) {
		// Direct Cloudflare edge connection: TCP peer itself is verified inside
		// Cloudflare's official IP ranges.
		if matchesAnyPrefix(peerAddr, cloudflareProxyPrefixes) {
			if addr, ok := resolveCloudflareClientIP(req.Header, trustedProxies); ok {
				return addr.String()
			}
		}
		return peerAddr.String()
	}

	// Peer is a trusted reverse proxy. Walk all X-Forwarded-For headers
	// right-to-left so proxy-appended hops take precedence over client prefixes.
	xffTokens := collectForwardedForTokens(req.Header.Values("X-Forwarded-For"))
	if addr, authoritative, ok := resolveFromHopChain(xffTokens, req.Header, trustedProxies); ok {
		if authoritative {
			return addr.String()
		}
		// All hops in X-Forwarded-For were trusted/internal; check X-Real-IP in
		// case the reverse proxy populated X-Real-IP with a public client IP.
		if realIP, ok := resolveRealIPHeader(req.Header, trustedProxies); ok && !matchesAnyPrefix(realIP, trustedProxies) {
			return realIP.String()
		}
		return addr.String()
	}

	if realIP, ok := resolveRealIPHeader(req.Header, trustedProxies); ok {
		return realIP.String()
	}

	forwardedTokens := collectRFC7239ForTokens(req.Header.Values("Forwarded"))
	if addr, _, ok := resolveFromHopChain(forwardedTokens, req.Header, trustedProxies); ok {
		return addr.String()
	}

	return peerAddr.String()
}

func resolveFromHopChain(tokens []string, headers http.Header, trustedProxies []netip.Prefix) (addr netip.Addr, authoritative bool, ok bool) {
	if len(tokens) == 0 {
		return netip.Addr{}, false, false
	}
	var fallbackTrusted netip.Addr
	hasFallbackTrusted := false

	for i := len(tokens) - 1; i >= 0; i-- {
		hop, valid := parseIPAddr(tokens[i])
		if !valid {
			break
		}
		if matchesAnyPrefix(hop, trustedProxies) {
			fallbackTrusted = hop
			hasFallbackTrusted = true
			continue
		}
		// Traffic went Client -> Cloudflare -> Trusted local reverse proxy.
		if matchesAnyPrefix(hop, cloudflareProxyPrefixes) {
			if cfAddr, cfOK := parseCloudflareDirectHeaders(headers); cfOK {
				return cfAddr, true, true
			}
			fallbackTrusted = hop
			hasFallbackTrusted = true
			continue
		}
		return hop, true, true
	}

	if hasFallbackTrusted {
		return fallbackTrusted, false, true
	}
	return netip.Addr{}, false, false
}

func resolveCloudflareClientIP(headers http.Header, trustedProxies []netip.Prefix) (netip.Addr, bool) {
	if addr, ok := parseCloudflareDirectHeaders(headers); ok {
		return addr, true
	}
	xffTokens := collectForwardedForTokens(headers.Values("X-Forwarded-For"))
	if addr, _, ok := resolveFromHopChain(xffTokens, headers, trustedProxies); ok {
		return addr, true
	}
	return netip.Addr{}, false
}

func parseCloudflareDirectHeaders(headers http.Header) (netip.Addr, bool) {
	if addr, ok := parseSingleHeaderIP(headers, "CF-Connecting-IP"); ok {
		return addr, true
	}
	if addr, ok := parseSingleHeaderIP(headers, "True-Client-IP"); ok {
		return addr, true
	}
	return netip.Addr{}, false
}

func resolveRealIPHeader(headers http.Header, trustedProxies []netip.Prefix) (netip.Addr, bool) {
	addr, ok := parseSingleHeaderIP(headers, "X-Real-IP")
	if !ok {
		return netip.Addr{}, false
	}
	if matchesAnyPrefix(addr, cloudflareProxyPrefixes) {
		if cfAddr, cfOK := resolveCloudflareClientIP(headers, trustedProxies); cfOK {
			return cfAddr, true
		}
	}
	return addr, true
}

func parseSingleHeaderIP(headers http.Header, headerName string) (netip.Addr, bool) {
	values := headers.Values(headerName)
	for i := len(values) - 1; i >= 0; i-- {
		raw := strings.TrimSpace(values[i])
		if raw == "" {
			continue
		}
		if strings.Contains(raw, ",") {
			parts := strings.Split(raw, ",")
			for j := len(parts) - 1; j >= 0; j-- {
				if addr, ok := parseIPAddr(parts[j]); ok {
					return addr, true
				}
			}
			continue
		}
		if addr, ok := parseIPAddr(raw); ok {
			return addr, true
		}
	}
	return netip.Addr{}, false
}

func collectForwardedForTokens(values []string) []string {
	if len(values) == 0 {
		return nil
	}
	tokens := make([]string, 0, len(values))
	for _, value := range values {
		for item := range strings.SplitSeq(value, ",") {
			trimmed := strings.TrimSpace(item)
			if trimmed != "" {
				tokens = append(tokens, trimmed)
			}
		}
	}
	return tokens
}

func collectRFC7239ForTokens(values []string) []string {
	if len(values) == 0 {
		return nil
	}
	tokens := make([]string, 0, len(values))
	for _, value := range values {
		for entry := range strings.SplitSeq(value, ",") {
			for param := range strings.SplitSeq(entry, ";") {
				key, rawVal, found := strings.Cut(strings.TrimSpace(param), "=")
				if !found || !strings.EqualFold(strings.TrimSpace(key), "for") {
					continue
				}
				cleaned := strings.Trim(strings.TrimSpace(rawVal), `"`)
				if cleaned != "" {
					tokens = append(tokens, cleaned)
				}
			}
		}
	}
	return tokens
}

func matchesAnyPrefix(addr netip.Addr, prefixes []netip.Prefix) bool {
	normalized := addr.Unmap().WithZone("")
	for _, prefix := range prefixes {
		if prefix.Contains(normalized) {
			return true
		}
	}
	return false
}

func parseIPAddr(raw string) (netip.Addr, bool) {
	trimmed := strings.Trim(strings.TrimSpace(raw), `"`)
	if trimmed == "" {
		return netip.Addr{}, false
	}
	if strings.HasPrefix(trimmed, "[") && strings.HasSuffix(trimmed, "]") {
		trimmed = trimmed[1 : len(trimmed)-1]
	}
	if addr, err := netip.ParseAddr(trimmed); err == nil {
		return addr.Unmap(), true
	}
	if host, _, err := net.SplitHostPort(trimmed); err == nil {
		if addr, err := netip.ParseAddr(host); err == nil {
			return addr.Unmap(), true
		}
	}
	return netip.Addr{}, false
}

func normalizeIPToken(raw string) string {
	if addr, ok := parseIPAddr(raw); ok {
		return addr.String()
	}
	return strings.TrimSpace(raw)
}
