package middleware

import (
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
)

const TraceAccessHeader = "X-Trace-Access"

// ProtectTraceLogs runs before authentication. In debug mode Gin recovery
// may dump the request, including cookies and custom verification headers.
func ProtectTraceLogs(c *gin.Context) {
	defer func() {
		if recovered := recover(); recovered != nil {
			safe := c.Request.Clone(c.Request.Context())
			safe.Header = nil
			safe.RequestURI = c.FullPath()
			safe.URL.Path, safe.URL.RawPath, safe.URL.RawQuery = c.FullPath(), "", ""
			c.Request = safe
			panic(recovered)
		}
	}()
	c.Next()
}

func TraceSessionRequired(c *gin.Context) {
	identity, ok := GetSessionAuthIdentity(c)
	headers := c.Request.Header
	if !ok || c.GetBool("use_access_token") || c.GetInt("role") != common.RoleRootUser || identity.UserID != c.GetInt("id") ||
		len(headers.Values("Authorization")) != 1 || len(headers.Values("X-Security-Proof")) > 1 || len(headers.Values(TraceAccessHeader)) > 1 {
		securityProofError(c, "SECURITY_ACTION_FORBIDDEN", service.ErrVerificationForbidden.Error())
		return
	}
	// These routes always require a dashboard Bearer token plus a separate
	// non-cookie header. Reject foreign browser origins even in local mode.
	site := c.GetHeader("Sec-Fetch-Site")
	if len(headers.Values("Origin")) != 0 || site != "" && site != "same-origin" {
		origin, valid := requestBrowserOrigin(c.Request)
		// With TLS terminated at the edge, browsers still send the original
		// HTTPS origin. Require same-origin fetch metadata and an exact Host
		// match. Forwarded headers never grant a different origin access.
		httpsOrigin, err := common.NormalizeOrigin("https://" + c.Request.Host)
		sameHTTPS := site == "same-origin" && err == nil && origin == httpsOrigin
		if !valid || !sameHTTPS && !isAllowedSessionOrigin(c.Request, origin) {
			securityProofError(c, "AUTH_ORIGIN_FORBIDDEN", "request origin is not allowed")
			return
		}
	}
	c.Next()
}

func TraceAccessRequired(c *gin.Context) {
	identity, ok := GetSessionAuthIdentity(c)
	if !ok || len(c.Request.Header.Values(TraceAccessHeader)) != 1 || service.CheckRelayTraceAccess(identity, c.GetHeader(TraceAccessHeader)) != nil {
		securityProofError(c, "SECURITY_PROOF_EXPIRED", "Security verification has expired. Please verify again.")
		if c.Request.Method == http.MethodGet {
			model.RecordAuditLog(c, model.AuditLog{
				UserId: c.GetInt("id"), Username: c.GetString("username"), ActorRole: c.GetInt("role"),
				Category: model.AuditCategorySecurity, Action: "channel.trace.denied", Content: "Request trace access denied", Success: false,
				Other: model.AuditOther{Op: &model.AuditOperation{Action: "channel.trace.denied"}},
			})
		}
		return
	}
	c.Next()
}
