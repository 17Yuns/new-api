package controller

import (
	"crypto/subtle"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/oauth"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
)

const (
	providerReturnPath = "/api/user/auth/oidc-logout-return"
	logoutCookie       = "__Host-new_api_logout"
	logoutPurpose      = "oidc_logout"
)

// A logout redirect is derived from the provider configuration, never from
// a return URL in the request. A changed authorization host invalidates it.
func validLogoutEndpoint(endpoint, authorization string) bool {
	end, err := url.Parse(endpoint)
	if err != nil || end.Scheme != "https" || end.Hostname() == "" || end.User != nil || end.RawQuery != "" || end.Fragment != "" || len(endpoint) > 512 || strings.ContainsAny(endpoint, "\\\r\n\t#?") {
		return false
	}
	auth, err := url.Parse(authorization)
	return err == nil && auth.Scheme == "https" && auth.User == nil && strings.EqualFold(end.Host, auth.Host)
}

func validateCustomOIDCLogout(c *gin.Context, p *model.CustomOAuthProvider) bool {
	if (p.ProviderLogout || p.EndSessionEndpoint != "") && !validLogoutEndpoint(p.EndSessionEndpoint, p.AuthorizationEndpoint) {
		common.ApiErrorT(c, "Use an HTTPS logout endpoint on the authorization server.")
		return false
	}
	if (p.ProviderLogout || p.SelectAccount) && p.Scopes != "" && !slices.Contains(strings.Fields(p.Scopes), "openid") {
		common.ApiErrorT(c, "Enable the openid scope for account switching or provider sign-out.")
		return false
	}
	return true
}

type oidcSessionPolicy struct {
	selectAccount bool
	logout        bool
	clientID      string
	endpoint      string
	callback      string
}

// Caller holds OptionMapRWMutex.RLock.
func oidcPolicy(slug string) oidcSessionPolicy {
	var policy oidcSessionPolicy
	var auth string
	if slug == "oidc" {
		p := system_setting.GetOIDCSettings()
		if !p.Enabled {
			return policy
		}
		policy = oidcSessionPolicy{selectAccount: p.SelectAccount, logout: p.ProviderLogout, clientID: p.ClientId, endpoint: p.EndSessionEndpoint}
		auth = p.AuthorizationEndpoint
	} else if provider, ok := oauth.GetProvider(slug).(*oauth.GenericOAuthProvider); ok && provider.IsEnabled() {
		p := provider.GetConfig()
		if !slices.Contains(strings.Fields(p.Scopes), "openid") {
			return policy
		}
		policy = oidcSessionPolicy{selectAccount: p.SelectAccount, logout: p.ProviderLogout, clientID: p.ClientId, endpoint: p.EndSessionEndpoint}
		auth = p.AuthorizationEndpoint
	}
	site, err := url.Parse(strings.TrimRight(system_setting.ServerAddress, "/"))
	if !policy.logout || policy.clientID == "" || !validLogoutEndpoint(policy.endpoint, auth) || err != nil || site.Scheme != "https" || site.Hostname() == "" || site.User != nil || site.RawQuery != "" || site.Fragment != "" || site.Path != "" {
		policy.logout = false
		return policy
	}
	policy.callback = site.String() + providerReturnPath
	return policy
}

// Local revocation has already committed. Failure to start an optional
// provider logout must never restore that session or expose its tokens.
func startProviderLogout(c *gin.Context, slug string) string {
	common.OptionMapRWMutex.RLock()
	p := oidcPolicy(slug)
	common.OptionMapRWMutex.RUnlock()
	if !p.logout || !strings.EqualFold(c.GetHeader("Origin")+providerReturnPath, p.callback) {
		return ""
	}
	state, _, err := model.CreateAuthFlow(model.AuthFlowCreate{Purpose: logoutPurpose, Provider: slug, ExpiresAt: time.Now().Add(oauthAuthFlowTTL)})
	if err != nil {
		return ""
	}
	binding := common.GenerateHMACWithKey([]byte("logout-browser:"+common.SessionSecret), state)
	http.SetCookie(c.Writer, &http.Cookie{Name: logoutCookie, Value: binding, Path: "/", HttpOnly: true, Secure: true, SameSite: http.SameSiteLaxMode, MaxAge: int(oauthAuthFlowTTL.Seconds())})
	params := url.Values{"client_id": {p.clientID}, "post_logout_redirect_uri": {p.callback}, "state": {state}}
	return p.endpoint + "?" + params.Encode()
}

func OIDCLogoutReturn(c *gin.Context) {
	setAuthNoStore(c)
	c.Header("Referrer-Policy", "no-referrer")
	destination := "/sign-in?provider_logout=incomplete"
	state := c.Query("state")
	binding, err := c.Cookie(logoutCookie)
	if err == nil && state != "" && len(c.QueryArray("state")) == 1 && subtle.ConstantTimeCompare([]byte(binding), []byte(common.GenerateHMACWithKey([]byte("logout-browser:"+common.SessionSecret), state))) == 1 {
		http.SetCookie(c.Writer, &http.Cookie{Name: logoutCookie, Path: "/", MaxAge: -1, Secure: true, HttpOnly: true, SameSite: http.SameSiteLaxMode})
		if _, err := model.ConsumeAuthFlow(state, model.AuthFlowMatch{Purpose: logoutPurpose}); err == nil && !c.Request.URL.Query().Has("error") {
			destination = "/sign-in"
		}
	}
	c.Redirect(http.StatusSeeOther, destination)
}
