package controller

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/oauth"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestAuthLogoutSessionBinding(t *testing.T) {
	user, _ := setupSecurityEnrollmentTest(t)
	sessionA, err := service.CreateLoginSession(user.Id, "password", "127.0.0.1", "agent-a")
	require.NoError(t, err)
	sessionB, err := service.CreateLoginSession(user.Id, "password", "127.0.0.1", "agent-b")
	require.NoError(t, err)

	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodPost, "/api/user/auth/logout", nil)
	c.Request.Header.Set("Authorization", "Bearer "+sessionA.AccessToken)
	c.Request.Header.Set("X-Auth-Session", sessionA.Session.SID)
	c.Request.AddCookie(&http.Cookie{Name: service.RefreshCookieName, Value: sessionB.RefreshToken})

	AuthLogout(c)

	assert.Equal(t, http.StatusConflict, recorder.Code)
	var response struct {
		Success bool   `json:"success"`
		Code    string `json:"code"`
	}
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &response))
	assert.False(t, response.Success)
	assert.Equal(t, "AUTH_SESSION_MISMATCH", response.Code)
	for _, sid := range []string{sessionA.Session.SID, sessionB.Session.SID} {
		stored, err := model.GetUserSessionBySID(sid)
		require.NoError(t, err)
		assert.Equal(t, model.UserSessionStatusActive, stored.Status)
	}

	previousSecure, previousTrusted := common.SessionCookieSecure, common.SessionCookieTrustedURLs
	common.SessionCookieSecure, common.SessionCookieTrustedURLs = true, nil
	t.Cleanup(func() {
		common.SessionCookieSecure, common.SessionCookieTrustedURLs = previousSecure, previousTrusted
	})
	router := gin.New()
	router.POST("/api/user/auth/logout", middleware.SessionCookieOriginGuard(), AuthLogout)
	for _, tc := range []struct {
		origin string
		want   int
	}{
		{"https://elsewhere.invalid", http.StatusForbidden},
		{"https://console.invalid", http.StatusOK},
		{"https://console.invalid", http.StatusOK}, // Logging out again is idempotent.
	} {
		req := httptest.NewRequest(http.MethodPost, "https://console.invalid/api/user/auth/logout", nil)
		req.Header.Set("Origin", tc.origin)
		req.Header.Set("Authorization", "Bearer "+sessionA.AccessToken)
		req.Header.Set("X-Auth-Session", sessionA.Session.SID)
		req.AddCookie(&http.Cookie{Name: service.RefreshCookieName, Value: sessionA.RefreshToken})
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		require.Equal(t, tc.want, rec.Code)
		stored, err := model.GetUserSessionBySID(sessionA.Session.SID)
		require.NoError(t, err)
		if tc.want == http.StatusForbidden {
			assert.Equal(t, model.UserSessionStatusActive, stored.Status)
			assert.Empty(t, rec.Result().Cookies())
			continue
		}
		assert.Equal(t, model.UserSessionStatusRevoked, stored.Status)
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
		assert.True(t, response.Success)
		var cleared bool
		for _, cookie := range rec.Result().Cookies() {
			if cookie.Name == service.RefreshCookieName {
				cleared = cookie.MaxAge < 0 && cookie.Path == "/api/user/auth" && cookie.Secure && cookie.HttpOnly
			}
		}
		assert.True(t, cleared)
	}
	stored, err := model.GetUserSessionBySID(sessionB.Session.SID)
	require.NoError(t, err)
	assert.Equal(t, model.UserSessionStatusActive, stored.Status)
	oidc := system_setting.GetOIDCSettings()
	original, site := *oidc, system_setting.ServerAddress
	t.Cleanup(func() { *oidc = original; system_setting.ServerAddress = site })
	system_setting.ServerAddress = "https://console.invalid"
	*oidc = system_setting.OIDCSettings{Enabled: true, ClientId: "test", AuthorizationEndpoint: "https://id.example/auth", EndSessionEndpoint: "https://id.example/logout", ProviderLogout: true}
	for _, endpoint := range []string{"http://id.example/logout", "https://elsewhere.invalid/logout", "https://id.example/logout?next=other", "https://attacker@id.example/logout"} {
		assert.False(t, validLogoutEndpoint(endpoint, oidc.AuthorizationEndpoint))
	}
	bundle, err := service.CreateLoginSession(user.Id, "oauth:oidc", "127.0.0.1", "browser")
	require.NoError(t, err)
	router.GET(providerReturnPath, OIDCLogoutReturn)
	request := httptest.NewRequest(http.MethodPost, "https://console.invalid/api/user/auth/logout", nil)
	request.Header.Set("Origin", system_setting.ServerAddress)
	request.Header.Set("Authorization", "Bearer "+bundle.AccessToken)
	request.Header.Set("X-Auth-Session", bundle.Session.SID)
	request.Header.Set("X-OIDC-Logout", "oidc")
	w := httptest.NewRecorder()
	router.ServeHTTP(w, request)
	var result struct {
		Data struct {
			Target string `json:"provider_logout_url"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(w.Body.Bytes(), &result))
	target, err := url.Parse(result.Data.Target)
	require.NoError(t, err)
	require.Equal(t, "id.example", target.Host)
	assert.Equal(t, system_setting.ServerAddress+providerReturnPath, target.Query().Get("post_logout_redirect_uri"))
	assert.Empty(t, target.Query().Get("id_token_hint"))
	stored, err = model.GetUserSessionBySID(bundle.Session.SID)
	require.NoError(t, err)
	assert.Equal(t, model.UserSessionStatusRevoked, stored.Status)
	var browser *http.Cookie
	for _, cookie := range w.Result().Cookies() {
		if cookie.Name == logoutCookie {
			browser = cookie
		}
	}
	require.NotNil(t, browser)
	assert.True(t, browser.HttpOnly)
	assert.True(t, browser.Secure)
	assert.Equal(t, http.SameSiteLaxMode, browser.SameSite)
	assert.Equal(t, "/", browser.Path)
	assert.Empty(t, browser.Domain)
	for i, want := range []string{"/sign-in?provider_logout=incomplete", "/sign-in", "/sign-in?provider_logout=incomplete"} {
		callback := httptest.NewRequest("GET", providerReturnPath+"?state="+target.Query().Get("state"), nil)
		if i != 0 {
			callback.AddCookie(browser)
		}
		response := httptest.NewRecorder()
		router.ServeHTTP(response, callback)
		assert.Equal(t, want, response.Header().Get("Location"))
	}
}

func TestWriteAuthSessionErrorMapsSessionGrowthLimits(t *testing.T) {
	gin.SetMode(gin.TestMode)
	tests := []struct {
		name           string
		err            error
		expectedStatus int
		expectedCode   string
	}{
		{
			name:           "active session limit",
			err:            model.ErrUserSessionLimit,
			expectedStatus: http.StatusConflict,
			expectedCode:   "AUTH_SESSION_LIMIT",
		},
		{
			name:           "issuance limit",
			err:            model.ErrUserSessionIssuanceLimit,
			expectedStatus: http.StatusTooManyRequests,
			expectedCode:   "AUTH_SESSION_ISSUANCE_LIMIT",
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(recorder)
			writeAuthSessionError(c, test.err)

			assert.Equal(t, test.expectedStatus, recorder.Code)
			var response struct {
				Success bool   `json:"success"`
				Code    string `json:"code"`
			}
			require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &response))
			assert.False(t, response.Success)
			assert.Equal(t, test.expectedCode, response.Code)
		})
	}
}

func TestSessionLimitDoesNotRecordRejectedLoginAsSuccessful(t *testing.T) {
	previousDB := model.DB
	previousRedis := common.RedisEnabled
	previousActiveLimit := common.UserSessionActiveLimit
	previousIssuanceLimit := common.UserSessionIssuanceLimit
	previousIssuanceWindow := common.UserSessionIssuanceWindowSeconds
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.UserSession{}, &model.TwoFA{}, &model.PasskeyCredential{}))
	model.DB = db
	common.RedisEnabled = false
	common.UserSessionActiveLimit = 1
	common.UserSessionIssuanceLimit = 100
	common.UserSessionIssuanceWindowSeconds = int64(common.DefaultUserSessionIssuanceWindowSeconds)
	t.Cleanup(func() {
		model.DB = previousDB
		common.RedisEnabled = previousRedis
		common.UserSessionActiveLimit = previousActiveLimit
		common.UserSessionIssuanceLimit = previousIssuanceLimit
		common.UserSessionIssuanceWindowSeconds = previousIssuanceWindow
	})

	const previousLastLoginAt = int64(123)
	user := &model.User{
		Username: "rejected-login-audit-user", Password: "unused", Role: common.RoleCommonUser,
		Status: common.UserStatusEnabled, Group: "default", AuthVersion: 1, LastLoginAt: previousLastLoginAt,
	}
	require.NoError(t, db.Create(user).Error)
	now := time.Now().Unix()
	require.NoError(t, db.Create(&model.UserSession{
		SID: "existing-active-session", UserID: user.Id, Version: 1, UserAuthVersion: user.AuthVersion,
		Status: model.UserSessionStatusActive, RefreshHash: "hash", LoginMethod: "password",
		CreatedAt: now, LastActiveAt: now, ExpiresAt: now + 3600,
	}).Error)

	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodPost, "/api/user/login", nil)
	setupLogin(user, nil, c)

	assert.Equal(t, http.StatusConflict, recorder.Code)
	var stored model.User
	require.NoError(t, db.First(&stored, user.Id).Error)
	assert.Equal(t, previousLastLoginAt, stored.LastLoginAt)
}

func TestOIDCLogoutProviderIsolationAndFailure(t *testing.T) {
	user, _ := setupSecurityEnrollmentTest(t)
	oidc := system_setting.GetOIDCSettings()
	original, site := *oidc, system_setting.ServerAddress
	slug := strings.Repeat("a", 64)
	t.Cleanup(func() {
		*oidc = original
		system_setting.ServerAddress = site
		oauth.UnregisterCustomProvider(slug)
	})
	system_setting.ServerAddress = "https://console.example"
	*oidc = system_setting.OIDCSettings{Enabled: true, ClientId: "console", AuthorizationEndpoint: "https://auth.example/authorize", EndSessionEndpoint: "https://auth.example/end"}
	custom := &model.CustomOAuthProvider{Slug: slug, Enabled: true, Scopes: "profile openid", ClientId: "alt", AuthorizationEndpoint: "https://other.example/auth", EndSessionEndpoint: "https://other.example/exit", ProviderLogout: true}
	require.NoError(t, oauth.RegisterCustom(slug, oauth.NewGenericOAuthProvider(custom)))
	for _, switchAccount := range []bool{false, true} {
		for _, logout := range []bool{false, true} {
			oidc.SelectAccount, oidc.ProviderLogout = switchAccount, logout
			rec := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(rec)
			c.Request = httptest.NewRequest(http.MethodGet, "/api/status", nil)
			GetStatus(c)
			var result struct {
				Data struct {
					Switch []string `json:"oidc_switch_providers"`
					Logout []string `json:"oidc_logout_providers"`
				} `json:"data"`
			}
			require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &result))
			assert.Equal(t, switchAccount, slices.Contains(result.Data.Switch, "oidc"))
			assert.Equal(t, logout, slices.Contains(result.Data.Logout, "oidc"))
			assert.NotContains(t, result.Data.Switch, slug)
			assert.Contains(t, result.Data.Logout, slug)
		}
	}
	router := gin.New()
	router.POST("/api/user/auth/logout", middleware.SessionCookieOriginGuard(), AuthLogout)
	router.GET(providerReturnPath, OIDCLogoutReturn)
	for _, tc := range []struct{ name, method, provider, callback string }{
		{"password", "password", slug, ""},
		{"different login provider", "oauth:oidc", slug, ""},
		{"local only", "oauth:" + slug, "", ""},
		{"cancelled", "oauth:" + slug, slug, "error"},
		{"expired", "oauth:" + slug, slug, "expired"},
		{"duplicate state", "oauth:" + slug, slug, "duplicate"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			bundle, err := service.CreateLoginSession(user.Id, tc.method, "127.0.0.1", "test")
			require.NoError(t, err)
			req := httptest.NewRequest(http.MethodPost, system_setting.ServerAddress+"/api/user/auth/logout", nil)
			req.Header.Set("Origin", system_setting.ServerAddress)
			req.Header.Set("Authorization", "Bearer "+bundle.AccessToken)
			req.Header.Set("X-Auth-Session", bundle.Session.SID)
			req.Header.Set("X-OIDC-Logout", tc.provider)
			req.AddCookie(&http.Cookie{Name: service.RefreshCookieName, Value: bundle.RefreshToken})
			w := httptest.NewRecorder()
			router.ServeHTTP(w, req)
			require.Equal(t, http.StatusOK, w.Code)
			var response struct {
				Data struct {
					Target string `json:"provider_logout_url"`
				} `json:"data"`
			}
			require.NoError(t, common.Unmarshal(w.Body.Bytes(), &response))
			stored, err := model.GetUserSessionBySID(bundle.Session.SID)
			require.NoError(t, err)
			assert.Equal(t, tc.method, stored.LoginMethod)
			require.Equal(t, model.UserSessionStatusRevoked, stored.Status)
			if tc.callback == "" {
				assert.Empty(t, response.Data.Target)
				return
			}
			target, err := url.Parse(response.Data.Target)
			require.NoError(t, err)
			require.Equal(t, "other.example", target.Host)
			require.Equal(t, "alt", target.Query().Get("client_id"))
			state := target.Query().Get("state")
			require.NotEmpty(t, state)
			flow, err := model.GetAuthFlow(state, model.AuthFlowMatch{Provider: slug, Purpose: logoutPurpose})
			require.NoError(t, err)
			path := providerReturnPath + "?state=" + url.QueryEscape(state)
			switch tc.callback {
			case "expired":
				require.NoError(t, model.DB.Model(flow).Update("expires_at", time.Now().Add(-time.Minute)).Error)
			case "error":
				path += "&error=access_denied"
			case "duplicate":
				path += "&state=" + url.QueryEscape(state)
			}
			callback := httptest.NewRequest(http.MethodGet, path, nil)
			for _, cookie := range w.Result().Cookies() {
				if cookie.Name == logoutCookie {
					callback.AddCookie(cookie)
				}
			}
			w = httptest.NewRecorder()
			router.ServeHTTP(w, callback)
			assert.Equal(t, http.StatusSeeOther, w.Code)
			assert.Equal(t, "/sign-in?provider_logout=incomplete", w.Header().Get("Location"))
			assert.Contains(t, w.Header().Get("Cache-Control"), "no-store")
			if tc.callback == "error" {
				_, err = model.GetAuthFlow(state, model.AuthFlowMatch{Purpose: logoutPurpose})
				assert.ErrorIs(t, err, model.ErrAuthFlowConsumed)
			}
			stored, err = model.GetUserSessionBySID(bundle.Session.SID)
			require.NoError(t, err)
			assert.Equal(t, model.UserSessionStatusRevoked, stored.Status)
		})
	}
}
