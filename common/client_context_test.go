package common

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestResolveClientIP(t *testing.T) {
	gin.SetMode(gin.TestMode)

	defaultProxies, _, err := ResolveTrustedProxies("")
	require.NoError(t, err)
	defaultPrefixes, err := parseTrustedProxyPrefixes(defaultProxies)
	require.NoError(t, err)

	tests := []struct {
		name            string
		remoteAddr      string
		headers         map[string][]string
		directOnly      bool
		trustedPlatform string
		want            string
	}{
		{
			name:       "direct public IPv4 ignores spoofed forwarded and CDN headers",
			remoteAddr: "198.51.100.10:54321",
			headers: map[string][]string{
				"X-Forwarded-For":  {"203.0.113.10"},
				"X-Real-IP":        {"203.0.113.11"},
				"CF-Connecting-IP": {"203.0.113.12"},
				"Forwarded":        {"for=203.0.113.13"},
			},
			want: "198.51.100.10",
		},
		{
			name:       "IPv4-mapped IPv6 remote address is unmapped",
			remoteAddr: "[::ffff:198.51.100.22]:443",
			want:       "198.51.100.22",
		},
		{
			name:            "TRUSTED_PROXIES none disables all proxy headers including the platform",
			remoteAddr:      "127.0.0.1:12345",
			directOnly:      true,
			trustedPlatform: "cloudflare",
			headers: map[string][]string{
				"X-Forwarded-For":  {"203.0.113.10"},
				"X-Real-IP":        {"203.0.113.11"},
				"CF-Connecting-IP": {"203.0.113.12"},
			},
			want: "127.0.0.1",
		},
		{
			name:       "trusted proxy stops at rightmost public hop in X-Forwarded-For",
			remoteAddr: "172.20.0.2:12345",
			headers: map[string][]string{
				"X-Forwarded-For": {"192.0.2.99, 203.0.113.10, 10.0.0.5"},
			},
			want: "203.0.113.10",
		},
		{
			name:       "combines multiple X-Forwarded-For headers in order",
			remoteAddr: "127.0.0.1:12345",
			headers: map[string][]string{
				"X-Forwarded-For": {"192.0.2.99", "203.0.113.44, 172.18.0.2"},
			},
			want: "203.0.113.44",
		},
		{
			name:       "strips IPv4 ports inside X-Forwarded-For",
			remoteAddr: "127.0.0.1:12345",
			headers: map[string][]string{
				"X-Forwarded-For": {"203.0.113.55:54321"},
			},
			want: "203.0.113.55",
		},
		{
			name:       "strips bracketed ports and unmaps IPv4-mapped IPv6 inside X-Forwarded-For",
			remoteAddr: "127.0.0.1:12345",
			headers: map[string][]string{
				"X-Forwarded-For": {"[::ffff:203.0.113.56]:54321"},
			},
			want: "203.0.113.56",
		},
		{
			name:       "falls back to X-Real-IP when X-Forwarded-For is absent",
			remoteAddr: "127.0.0.1:12345",
			headers: map[string][]string{
				"X-Real-IP": {"203.0.113.66:443"},
			},
			want: "203.0.113.66",
		},
		{
			name:       "prefers public X-Real-IP when X-Forwarded-For only contains loopback",
			remoteAddr: "127.0.0.1:12345",
			headers: map[string][]string{
				"X-Forwarded-For": {"127.0.0.1"},
				"X-Real-IP":       {"203.0.113.67"},
			},
			want: "203.0.113.67",
		},
		{
			name:       "preserves internal LAN client IP behind trusted local proxy",
			remoteAddr: "127.0.0.1:12345",
			headers: map[string][]string{
				"X-Forwarded-For": {"192.168.1.55, 172.18.0.1"},
			},
			want: "192.168.1.55",
		},
		{
			name:       "parses RFC 7239 Forwarded header with IPv6 port",
			remoteAddr: "127.0.0.1:12345",
			headers: map[string][]string{
				"Forwarded": {`for="[2001:db8:cafe::17]:4711";proto=https;by=127.0.0.1`},
			},
			want: "2001:db8:cafe::17",
		},
		{
			name:       "unwraps CF-Connecting-IP when request arrives via Cloudflare to local proxy",
			remoteAddr: "127.0.0.1:12345",
			headers: map[string][]string{
				"X-Forwarded-For":  {"203.0.113.50, 162.158.1.2"},
				"CF-Connecting-IP": {"203.0.113.50"},
			},
			want: "203.0.113.50",
		},
		{
			name:       "unwraps CF-Connecting-IP when TCP peer is directly Cloudflare",
			remoteAddr: "162.158.1.2:443",
			headers: map[string][]string{
				"CF-Connecting-IP": {"203.0.113.51"},
			},
			want: "203.0.113.51",
		},
		{
			name:       "rejects spoofed CF-Connecting-IP when attacker hits local proxy directly",
			remoteAddr: "127.0.0.1:12345",
			headers: map[string][]string{
				"X-Forwarded-For":  {"1.1.1.1, 162.158.1.2, 198.51.100.77"},
				"CF-Connecting-IP": {"1.1.1.1"},
			},
			want: "198.51.100.77",
		},
		{
			name:            "honors explicit TRUSTED_PLATFORM header",
			remoteAddr:      "198.51.100.99:443",
			trustedPlatform: "edgeone",
			headers: map[string][]string{
				"EO-Connecting-IP": {"203.0.113.88"},
			},
			want: "203.0.113.88",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
			req.RemoteAddr = tc.remoteAddr
			for k, vals := range tc.headers {
				for _, v := range vals {
					req.Header.Add(k, v)
				}
			}
			prefixes := defaultPrefixes
			if tc.directOnly {
				prefixes = nil
			}
			platformHeader, err := ResolveTrustedPlatform(tc.trustedPlatform)
			require.NoError(t, err)
			assert.Equal(t, tc.want, ResolveClientIP(req, prefixes, platformHeader))
		})
	}
}

func TestConfigureTrustedProxiesMiddlewareSetsResolvedClientIP(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Setenv("TRUSTED_PLATFORM", "")
	engine := gin.New()
	proxies, _, err := ResolveTrustedProxies("")
	require.NoError(t, err)
	require.NoError(t, ConfigureTrustedProxies(engine, proxies))
	engine.POST("/v1/messages", func(c *gin.Context) {
		c.String(http.StatusOK, ClientIP(c))
	})

	req := httptest.NewRequest(http.MethodPost, "/v1/messages", nil)
	req.RemoteAddr = "127.0.0.1:50000"
	req.Header.Add("X-Forwarded-For", "192.0.2.1")
	req.Header.Add("X-Forwarded-For", "203.0.113.70:54321")
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "203.0.113.70", rec.Body.String())
}

func TestConfigureTrustedProxiesDirectModeOverridesPlatform(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Setenv("TRUSTED_PLATFORM", "edgeone")
	proxies, _, err := ResolveTrustedProxies("none")
	require.NoError(t, err)
	engine := gin.New()
	require.NoError(t, ConfigureTrustedProxies(engine, proxies))
	engine.GET("/", func(c *gin.Context) {
		c.String(http.StatusOK, "%s %s", c.ClientIP(), ClientIP(c))
	})
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.RemoteAddr = "127.0.0.1:50000"
	req.Header.Set("EO-Connecting-IP", "203.0.113.42")
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "127.0.0.1 127.0.0.1", rec.Body.String())
}

func TestDetectClientInfoFromRequest(t *testing.T) {
	tests := []struct {
		name           string
		path           string
		tokenName      string
		headers        map[string]string
		wantKey        string
		wantName       string
		wantSurface    string
		wantSurfaceTag string
		wantVersion    string
		wantCat        string
		wantReferer    string
	}{
		{
			name: "Claude Code CLI beats Anthropic Stainless SDK headers",
			path: "/v1/messages",
			headers: map[string]string{
				"User-Agent":                  "claude-cli/2.1.76 (external, cli)",
				"X-App":                       "cli",
				"Anthropic-Version":           "2023-06-01",
				"X-Stainless-Lang":            "js",
				"X-Stainless-Package-Version": "0.39.0",
			},
			wantKey:        "claude_code",
			wantName:       "Claude Code",
			wantSurface:    ClientSurfaceCLI,
			wantSurfaceTag: "CLI",
			wantVersion:    "2.1.76",
			wantCat:        ClientCategoryHarness,
		},
		{
			name: "Claude Code VS Code extension detected over claude-cli prefix",
			path: "/v1/messages",
			headers: map[string]string{
				"User-Agent": "claude-cli/2.1.76 (external, claude-vscode, agent-sdk/0.2.76)",
				"X-App":      "cli",
			},
			wantKey:        "claude_code",
			wantName:       "Claude Code",
			wantSurface:    ClientSurfaceIDE,
			wantSurfaceTag: "VS Code",
			wantVersion:    "2.1.76",
			wantCat:        ClientCategoryHarness,
		},
		{
			name: "Claude Code Desktop app detected",
			path: "/v1/messages",
			headers: map[string]string{
				"User-Agent": "claude-cli/2.1.76 (external, claude-desktop)",
			},
			wantKey:        "claude_code",
			wantName:       "Claude Code",
			wantSurface:    ClientSurfaceDesktop,
			wantSurfaceTag: "Desktop",
			wantVersion:    "2.1.76",
			wantCat:        ClientCategoryHarness,
		},
		{
			name: "Claude Code Agent SDK detected",
			path: "/v1/messages",
			headers: map[string]string{
				"User-Agent": "claude-cli/2.1.76 (external, sdk-ts)",
			},
			wantKey:        "claude_code",
			wantName:       "Claude Code",
			wantSurface:    ClientSurfaceSDK,
			wantSurfaceTag: "SDK",
			wantVersion:    "2.1.76",
			wantCat:        ClientCategoryHarness,
		},
		{
			name: "Codex CLI detected from Originator and Codex headers",
			path: "/v1/responses",
			headers: map[string]string{
				"Originator":         "codex_cli_rs",
				"User-Agent":         "codex_cli_rs/0.24.0 (macOS 15.3.0; arm64)",
				"X-Codex-Turn-State": "turn-1",
			},
			wantKey:        "codex",
			wantName:       "Codex",
			wantSurface:    ClientSurfaceCLI,
			wantSurfaceTag: "CLI",
			wantVersion:    "0.24.0",
			wantCat:        ClientCategoryHarness,
		},
		{
			name: "Codex VS Code plugin detected from Originator",
			path: "/v1/responses",
			headers: map[string]string{
				"Originator": "codex_vscode",
				"User-Agent": "codex_vscode/0.4.2 (macOS 15.3.0; arm64)",
			},
			wantKey:        "codex",
			wantName:       "Codex",
			wantSurface:    ClientSurfaceIDE,
			wantSurfaceTag: "VS Code",
			wantVersion:    "0.4.2",
			wantCat:        ClientCategoryHarness,
		},
		{
			name: "Codex JetBrains plugin detected from Originator",
			path: "/v1/responses",
			headers: map[string]string{
				"Originator": "codex_jetbrains",
				"User-Agent": "codex_cli_rs/0.24.0 (macOS 15.3.0; arm64)",
			},
			wantKey:        "codex",
			wantName:       "Codex",
			wantSurface:    ClientSurfaceIDE,
			wantSurfaceTag: "JetBrains",
			wantVersion:    "0.24.0",
			wantCat:        ClientCategoryHarness,
		},
		{
			name: "Codex Desktop app detected from Originator and spaced User-Agent",
			path: "/v1/responses",
			headers: map[string]string{
				"Originator": "Codex Desktop",
				"User-Agent": "Codex Desktop/1.0.12 (macOS 15.3.0; arm64)",
			},
			wantKey:        "codex",
			wantName:       "Codex",
			wantSurface:    ClientSurfaceDesktop,
			wantSurfaceTag: "Desktop",
			wantVersion:    "1.0.12",
			wantCat:        ClientCategoryHarness,
		},
		{
			name: "Codex ChatGPT Desktop originator detected",
			path: "/v1/responses",
			headers: map[string]string{
				"Originator": "codex_chatgpt_desktop",
				"User-Agent": "codex_cli_rs/0.26.0 (macOS 15.3.0; arm64)",
			},
			wantKey:        "codex",
			wantName:       "Codex",
			wantSurface:    ClientSurfaceDesktop,
			wantSurfaceTag: "Desktop",
			wantVersion:    "0.26.0",
			wantCat:        ClientCategoryHarness,
		},
		{
			name: "OpenCode CLI beats Vercel AI SDK in same User-Agent",
			path: "/v1/chat/completions",
			headers: map[string]string{
				"User-Agent":   "opencode/0.15.2 ai-sdk/4.3.0",
				"HTTP-Referer": "https://opencode.ai/docs?secret=1",
				"X-Title":      "opencode",
			},
			wantKey:        "opencode",
			wantName:       "OpenCode",
			wantSurface:    ClientSurfaceCLI,
			wantSurfaceTag: "CLI",
			wantVersion:    "0.15.2",
			wantCat:        ClientCategoryHarness,
			wantReferer:    "https://opencode.ai",
		},
		{
			name: "OpenCode Desktop detected",
			path: "/v1/chat/completions",
			headers: map[string]string{
				"User-Agent": "opencode-desktop/0.18.0",
				"X-Title":    "OpenCode Desktop",
			},
			wantKey:        "opencode",
			wantName:       "OpenCode",
			wantSurface:    ClientSurfaceDesktop,
			wantSurfaceTag: "Desktop",
			wantVersion:    "0.18.0",
			wantCat:        ClientCategoryHarness,
		},
		{
			name: "Cursor detected from custom headers",
			path: "/v1/chat/completions",
			headers: map[string]string{
				"User-Agent":              "OpenAI/JS 4.86.0",
				"X-Cursor-Client-Version": "0.48.6",
			},
			wantKey:     "cursor",
			wantName:    "Cursor",
			wantVersion: "0.48.6",
			wantCat:     ClientCategoryHarness,
		},
		{
			name: "Cline detected from Referer and X-Title over OpenAI SDK",
			path: "/v1/chat/completions",
			headers: map[string]string{
				"User-Agent":   "OpenAI/JS 4.80.0",
				"HTTP-Referer": "https://cline.bot",
				"X-Title":      "Cline",
			},
			wantKey:     "cline",
			wantName:    "Cline",
			wantCat:     ClientCategoryHarness,
			wantReferer: "https://cline.bot",
		},
		{
			name: "Roo Code detected from GitHub referer",
			path: "/v1/chat/completions",
			headers: map[string]string{
				"HTTP-Referer": "https://github.com/RooVetGit/Roo-Code",
				"X-Title":      "Roo Code",
			},
			wantKey:     "roo_code",
			wantName:    "Roo Code",
			wantCat:     ClientCategoryHarness,
			wantReferer: "https://github.com",
		},
		{
			name: "Kilo Code detected",
			path: "/v1/chat/completions",
			headers: map[string]string{
				"HTTP-Referer": "https://kilocode.ai",
				"X-Title":      "Kilo Code",
			},
			wantKey:     "kilo_code",
			wantName:    "Kilo Code",
			wantCat:     ClientCategoryHarness,
			wantReferer: "https://kilocode.ai",
		},
		{
			name: "Gemini CLI detected",
			path: "/v1beta/models/gemini-2.5-pro:generateContent",
			headers: map[string]string{
				"User-Agent": "GeminiCLI/0.3.1 (darwin; arm64)",
			},
			wantKey:     "gemini_cli",
			wantName:    "Gemini CLI",
			wantVersion: "0.3.1",
			wantCat:     ClientCategoryHarness,
		},
		{
			name: "Cherry Studio detected",
			path: "/v1/chat/completions",
			headers: map[string]string{
				"HTTP-Referer": "https://cherry-ai.com",
				"X-Title":      "Cherry Studio",
			},
			wantKey:     "cherry_studio",
			wantName:    "Cherry Studio",
			wantCat:     ClientCategoryApp,
			wantReferer: "https://cherry-ai.com",
		},
		{
			name: "Anthropic Python SDK detected",
			path: "/v1/messages",
			headers: map[string]string{
				"User-Agent":                  "Anthropic/Python 0.49.0",
				"Anthropic-Version":           "2023-06-01",
				"X-Stainless-Lang":            "python",
				"X-Stainless-Package-Version": "0.49.0",
			},
			wantKey:     "anthropic_sdk",
			wantName:    "Anthropic Python SDK",
			wantVersion: "0.49.0",
			wantCat:     ClientCategorySDK,
		},
		{
			name: "OpenAI Python SDK detected",
			path: "/v1/chat/completions",
			headers: map[string]string{
				"User-Agent": "OpenAI/Python 1.68.2",
			},
			wantKey:     "openai_sdk",
			wantName:    "OpenAI Python SDK",
			wantVersion: "1.68.2",
			wantCat:     ClientCategorySDK,
		},
		{
			name: "curl tool detected",
			path: "/v1/chat/completions",
			headers: map[string]string{
				"User-Agent": "curl/8.10.1",
			},
			wantKey:     "curl",
			wantName:    "curl",
			wantVersion: "8.10.1",
			wantCat:     ClientCategoryTool,
		},
		{
			name: "does not false-match amp inside example product token or evil referer path",
			path: "/v1/chat/completions",
			headers: map[string]string{
				"User-Agent":   "example/1.2.3",
				"HTTP-Referer": "https://evil.example/cursor/cline",
			},
			wantKey:     "unknown",
			wantName:    "example",
			wantVersion: "1.2.3",
			wantCat:     ClientCategoryTool,
			wantReferer: "https://evil.example",
		},
		{
			name:      "built-in Playground route",
			path:      "/pg/chat/completions",
			tokenName: "playground-default",
			headers: map[string]string{
				"User-Agent": "Mozilla/5.0 Chrome/135.0.0.0 Safari/537.36",
			},
			wantKey:  "playground",
			wantName: "Playground",
			wantCat:  ClientCategoryApp,
		},
		{
			name: "custom X-Title falls back to custom_app",
			path: "/v1/chat/completions",
			headers: map[string]string{
				"User-Agent": "OpenAI/JS 4.80.0",
				"X-Title":    "My Internal Agent",
			},
			wantKey:  "custom_app",
			wantName: "My Internal Agent",
			wantCat:  ClientCategoryApp,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, tc.path, nil)
			for k, v := range tc.headers {
				req.Header.Set(k, v)
			}
			info := DetectClientInfoFromRequest(req, tc.path, tc.tokenName)
			require.NotNil(t, info)
			assert.Equal(t, tc.wantKey, info.Key)
			assert.Equal(t, tc.wantName, info.Name)
			assert.Equal(t, tc.wantSurface, info.Surface)
			assert.Equal(t, tc.wantSurfaceTag, info.SurfaceTag)
			assert.Equal(t, tc.wantVersion, info.Version)
			assert.Equal(t, tc.wantCat, info.Category)
			if tc.wantReferer != "" {
				assert.Equal(t, tc.wantReferer, info.Referer)
			}
		})
	}
}
