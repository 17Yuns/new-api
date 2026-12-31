package router

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/controller"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/service/authz"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestChannelDefaultBaseURLsRequireReadPermission(t *testing.T) {
	assertChannelRoutePermission(t, http.MethodGet, "/default_base_urls", authz.ChannelRead, controller.GetChannelDefaultBaseURLs)

	gin.SetMode(gin.TestMode)
	engine := gin.New()
	registerChannelRoutes(engine.Group("/api"))
	recorder := httptest.NewRecorder()
	engine.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/api/channel/default_base_urls", nil))
	assert.Equal(t, http.StatusUnauthorized, recorder.Code)
}

func TestChannelStatusRoutesUseExpectedPermissions(t *testing.T) {
	assertChannelRoutePermission(t, http.MethodGet, "/priority/order", authz.ChannelRead, controller.GetChannelPriorityOrder)
	assertChannelRoutePermission(t, http.MethodPost, "/priority/reorder", authz.ChannelWrite, controller.ReorderChannelPriority)
	assertChannelRoutePermission(t, http.MethodGet, "/:id/vllm/status", authz.ChannelRead, controller.GetVLLMChannelStatus)
	assertChannelRoutePermission(t, http.MethodGet, "/:id/sglang/status", authz.ChannelRead, controller.GetSGLangChannelStatus)
	assertChannelRoutePermission(t, http.MethodPost, "/:id/status", authz.ChannelOperate, controller.UpdateChannelStatus)
	assertChannelRoutePermission(t, http.MethodPost, "/status/batch", authz.ChannelOperate, controller.BatchUpdateChannelStatus)
	assertChannelRoutePermission(t, http.MethodPut, "/", authz.ChannelWrite, controller.UpdateChannel)
}

func TestChannelDeleteRoutesUseSensitiveWritePermission(t *testing.T) {
	assertChannelRoutePermission(t, http.MethodDelete, "/:id", authz.ChannelSensitiveWrite, controller.DeleteChannel)
	assertChannelRoutePermission(t, http.MethodPost, "/batch", authz.ChannelSensitiveWrite, controller.DeleteChannelBatch)
	assertChannelRoutePermission(t, http.MethodDelete, "/disabled", authz.ChannelSensitiveWrite, controller.DeleteDisabledChannel)
	assertChannelRoutePermission(t, http.MethodPut, "/", authz.ChannelWrite, controller.UpdateChannel)
	assertChannelRoutePermission(t, http.MethodPut, "/tag", authz.ChannelWrite, controller.EditTagChannels)
	assertChannelRoutePermission(t, http.MethodPost, "/batch/tag", authz.ChannelWrite, controller.BatchSetChannelTag)
}

func TestPluginLoginRoutesUseExpectedPermissions(t *testing.T) {
	assertChannelRoutePermission(t, http.MethodPost, "/:id/plugin_login", authz.ChannelSensitiveWrite, controller.StartPluginLogin)
	assertChannelRoutePermission(t, http.MethodPost, "/:id/plugin_login/continue", authz.ChannelSensitiveWrite, controller.ContinuePluginLogin)
	assertChannelRoutePermission(t, http.MethodPost, "/plugin_login/callback", authz.ChannelSensitiveWrite, controller.CompletePluginLoginCallback)
	assertChannelRoutePermission(t, http.MethodGet, "/:id/plugin_credentials", authz.ChannelRead, controller.GetPluginCredentials)
}

func TestChannelStatusRoutesRegisterWithoutConflict(t *testing.T) {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	api := engine.Group("/api")

	require.NotPanics(t, func() {
		registerChannelRoutes(api)
	})
}

func assertChannelRoutePermission(t *testing.T, method string, path string, permission authz.Permission, handler any) {
	t.Helper()
	for _, route := range channelPermissionRoutes {
		if route.method == method && route.path == path {
			assert.Equal(t, permission, route.permission)
			assert.Equal(t, reflect.ValueOf(handler).Pointer(), reflect.ValueOf(route.handler).Pointer())
			return
		}
	}
	t.Fatalf("route %s %s not found", method, path)
}

func TestRelayTraceAuthorization(t *testing.T) {
	setupRelayRouterTestDB(t)
	require.NoError(t, model.DB.AutoMigrate(&model.UserSession{}, &model.UserAccessToken{}, &model.TwoFA{}, &model.PasskeyCredential{}, &model.AuditLog{}, &model.AuthFlow{}, &model.RelayTrace{}, &model.RelayTraceChannel{}, &model.RelayTracePolicy{}))
	previous := common.PasswordLoginEnabled
	common.PasswordLoginEnabled = true
	t.Cleanup(func() { common.PasswordLoginEnabled = previous })
	engine := gin.New()
	registerChannelRoutes(engine.Group("/api"))
	assertChannelRoutePermission(t, http.MethodGet, "/activity", authz.ChannelRead, controller.GetChannelActivity)
	var root model.User
	login := func(name string, role int) string {
		user := model.User{Username: name, Password: "test-hash", AffCode: name, Role: role, Group: "default", Status: common.UserStatusEnabled, AuthVersion: 1}
		require.NoError(t, model.DB.Create(&user).Error)
		if role == common.RoleRootUser {
			root = user
		}
		session, err := service.CreateLoginSession(user.Id, "password", "127.0.0.1", "trace-test")
		require.NoError(t, err)
		return session.AccessToken
	}
	ordinary := login("ordinary", common.RoleCommonUser)
	admin := login("admin", common.RoleAdminUser)
	token := login("root", common.RoleRootUser)
	identity, err := service.ParseAccessToken(token)
	require.NoError(t, err)
	other, err := service.CreateLoginSession(root.Id, "password", "127.0.0.1", "other-session")
	require.NoError(t, err)
	pat := model.AccessTokenPrefix + strings.Repeat("t", 43)
	grant := model.UserAccessToken{Name: "test", TokenHash: model.AccessTokenFingerprint(pat), TokenHint: model.AccessTokenHint(pat)}
	require.NoError(t, grant.SetScopes([]string{"channel:read", "option:write", "log:read"}))
	require.NoError(t, model.CreateUserAccessToken(root.Id, &grant, service.AccessTokenMaxPerUser))
	send := func(method, path, bearer, access, proof, body, origin string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, "/api/channel/traces"+path, strings.NewReader(body))
		if bearer != "" {
			req.Header.Set("Authorization", "Bearer "+bearer)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set(middleware.TraceAccessHeader, access)
		req.Header.Set("X-Security-Proof", proof)
		req.Header.Set("New-Api-User", "1")
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		rec := httptest.NewRecorder()
		engine.ServeHTTP(rec, req)
		assert.Contains(t, rec.Header().Get("Cache-Control"), "no-store")
		return rec
	}
	issue := func(scope, context string) string {
		binding, err := service.BindVerificationOperation(service.VerificationOperation{Scope: scope, Context: []byte(context)})
		require.NoError(t, err)
		proof, _, err := service.IssueSecurityProof(identity, service.VerificationMethodPassword, binding)
		require.NoError(t, err)
		return proof
	}
	unlock := func() string {
		proof := issue(service.VerificationScopeRelayTraceRead, "")
		assert.Equal(t, http.StatusForbidden, send("POST", "/session", token, "", proof, "", "https://foreign.invalid").Code)
		res := send("POST", "/session", token, "", proof, "", "")
		require.Equal(t, http.StatusOK, res.Code)
		var result struct {
			Data struct {
				Access string `json:"access"`
			} `json:"data"`
		}
		require.NoError(t, common.Unmarshal(res.Body.Bytes(), &result))
		require.NotEmpty(t, result.Data.Access)
		assert.Equal(t, http.StatusForbidden, send("POST", "/session", token, "", proof, "", "").Code)
		return result.Data.Access
	}
	assert.Equal(t, http.StatusForbidden, send("POST", "/session", token, "", "", "", "").Code)
	read := unlock()
	t.Run("channel activity returns only aggregate data", func(t *testing.T) {
		require.NoError(t, model.DB.AutoMigrate(&model.ChannelActivitySnapshot{}))
		stop := service.StartRelayMonitor()
		defer stop()
		channel := model.ChannelActivitySnapshot{Worker: "another", SeenMS: time.Now().UnixMilli(),
			Counters: []byte(`{"channels":{"19":{"active":3,"started":4,"user_id":11,"model":"private-model","request_body":"private-text"}}}`)}
		require.NoError(t, model.SaveChannelActivity(t.Context(), channel))
		for _, tc := range []struct {
			bearer string
			want   int
		}{
			{"", http.StatusUnauthorized}, {ordinary, http.StatusForbidden}, {token, http.StatusOK}, {pat, http.StatusOK},
		} {
			req := httptest.NewRequest("GET", "/api/channel/activity?include_traces=true", nil)
			if tc.bearer != "" {
				req.Header.Set("Authorization", "Bearer "+tc.bearer)
			}
			rec := httptest.NewRecorder()
			engine.ServeHTTP(rec, req)
			require.Equal(t, tc.want, rec.Code)
			if tc.want == http.StatusOK {
				assert.Contains(t, rec.Header().Get("Cache-Control"), "no-store")
				assert.Contains(t, rec.Body.String(), `"active":3`)
			}
			assert.NotContains(t, rec.Body.String(), "private-")
			assert.NotContains(t, rec.Body.String(), "user_id")
			assert.NotContains(t, rec.Body.String(), "request_body")
		}
	})
	const secret = "private-prompt"
	row := model.RelayTrace{RequestID: "trace1", UserID: root.Id, StartedMS: time.Now().UnixMilli(), Status: "success", Redacted: true, RouteData: "[]"}
	require.NoError(t, row.SealPayload(&model.RelayTracePayload{RequestBody: secret}))
	require.NoError(t, model.StoreRelayTraces(t.Context(), []model.RelayTrace{row}))
	for _, tc := range []struct {
		name, bearer, access string
		status               int
	}{
		{"guest", "", read, http.StatusUnauthorized},
		{"ordinary", ordinary, read, http.StatusForbidden},
		{"admin", admin, read, http.StatusForbidden},
		{"personal access token", pat, read, http.StatusForbidden},
		{"other session", other.AccessToken, read, http.StatusForbidden},
		{"forged access", token, strings.Repeat("x", 43), http.StatusForbidden},
		{"unverified root", token, "", http.StatusForbidden},
	} {
		t.Run(tc.name, func(t *testing.T) {
			for _, path := range []string{"", "/trace1?raw=1&role=100"} {
				res := send("GET", path, tc.bearer, tc.access, "", "", "")
				assert.Equal(t, tc.status, res.Code)
				assert.NotContains(t, res.Body.String(), secret)
			}
			assert.Equal(t, tc.status, send("POST", "/settings", tc.bearer, tc.access, "", "{}", "").Code)
		})
	}
	list := send("GET", "", token, read, "", "", "")
	require.Equal(t, http.StatusOK, list.Code)
	assert.NotContains(t, list.Body.String(), secret)
	assert.Contains(t, list.Body.String(), "trace1")
	res := send("GET", "/trace1", token, read, "", "", "")
	require.Equal(t, http.StatusOK, res.Code)
	assert.Contains(t, res.Body.String(), secret)
	t.Run("audit unavailable denies access to payload", func(t *testing.T) {
		logDB := model.LOG_DB
		t.Cleanup(func() { model.LOG_DB = logDB })
		model.LOG_DB = nil
		denied := send("GET", "/trace1", token, read, "", "", "")
		assert.Equal(t, http.StatusServiceUnavailable, denied.Code)
		assert.NotContains(t, denied.Body.String(), secret)
	})
	for _, h := range []struct {
		name      string
		origin    string
		site      string
		duplicate string
		status    int
	}{
		{"https at edge", "https://dashboard.test", "same-origin", "", 200},
		{"different port", "https://dashboard.test:8181", "same-origin", "", 403},
		{"unknown cross-origin", "https://other.test", "cross-site", "", 403},
		{"ambiguous authorization", "https://dashboard.test", "same-origin", "Authorization", 403},
		{"ambiguous grant", "https://dashboard.test", "same-origin", middleware.TraceAccessHeader, 403},
		{"ambiguous proof", "https://dashboard.test", "same-origin", "X-Security-Proof", 403},
	} {
		t.Run(h.name, func(t *testing.T) {
			req := httptest.NewRequest("GET", "http://dashboard.test/api/channel/traces/trace1", nil)
			req.Header.Set("Origin", h.origin)
			req.Header.Set("Sec-Fetch-Site", h.site)
			req.Header.Set("Authorization", "Bearer "+token)
			req.Header.Set(middleware.TraceAccessHeader, read)
			req.Header.Set("X-Security-Proof", "")
			if h.duplicate != "" {
				req.Header.Add(h.duplicate, "second")
			}
			rec := httptest.NewRecorder()
			engine.ServeHTTP(rec, req)
			assert.Equal(t, h.status, rec.Code)
			if h.status != 200 {
				assert.NotContains(t, rec.Body.String(), secret)
			}
		})
	}
	assert.Equal(t, 403, send("POST", "/close", other.AccessToken, read, "", "", "").Code)
	assert.Equal(t, 200, send("GET", "/trace1", token, read, "", "", "").Code)
	assert.Equal(t, 400, send("GET", "?channel_id=-3", token, read, "", "", "").Code)
	assert.Equal(t, 400, send("GET", "?status=other", token, read, "", "", "").Code)
	assert.Equal(t, 404, send("GET", "/missing", token, read, "", "", "").Code)
	const settings = `{"enabled":true,"capture":true,"redact":true,"revision":0,"body_kib":32,"retention_hours":1}`
	proof := issue(service.VerificationScopeRelayTraceSettings, settings)
	modified := strings.Replace(settings, `"redact":true`, `"redact":false`, 1)
	invalid := strings.Replace(settings, `"redact":true`, `"redact":null`, 1)
	for _, malformed := range []string{invalid,
		strings.Replace(settings, `"redact":true`, `"redact":false,"redact":true`, 1),
		strings.Replace(settings, `"redact":true,`, "", 1),
		strings.Replace(settings, `"body_kib":32`, `"body_kib":257`, 1),
		strings.Replace(settings, `"retention_hours":1`, `"retention_hours":0`, 1),
		strings.Replace(settings, `"enabled":true`, `"enabled":true,"raw":true`, 1),
	} {
		assert.Equal(t, 400, send("POST", "/settings", token, read, proof, malformed, "").Code)
	}
	assert.Equal(t, 403, send("POST", "/settings", token, read, proof, modified, "").Code)
	assert.Equal(t, 403, send("POST", "/settings", token, read, issue(service.VerificationScopeRelayTraceRead, ""), settings, "").Code)
	assert.Equal(t, 200, send("POST", "/settings", token, read, proof, settings, "").Code)
	assert.Equal(t, 403, send("POST", "/settings", token, read, proof, settings, "").Code)
	assert.Equal(t, 409, send("POST", "/settings", token, read, issue(service.VerificationScopeRelayTraceSettings, settings), settings, "").Code)
	// Saving a less restrictive policy never restores content from a
	// previous opt-in, even if a stale worker tries to publish it again.
	updatePolicy := func(revision int, redact bool, hours int) {
		settings := fmt.Sprintf(`{"enabled":true,"capture":true,"redact":%t,"revision":%d,"body_kib":32,"retention_hours":%d}`, redact, revision, hours)
		require.Equal(t, 200, send("POST", "/settings", token, read, issue(service.VerificationScopeRelayTraceSettings, settings), settings, "").Code)
	}
	updatePolicy(1, false, 1)
	row.Redacted = false
	row.Revision = 2
	row.RequestID = "raw"
	require.NoError(t, row.SealPayload(&model.RelayTracePayload{RequestBody: secret}))
	require.NoError(t, model.StoreRelayTraces(t.Context(), []model.RelayTrace{row}))
	updatePolicy(2, false, 2)
	assert.Contains(t, send("GET", "/raw", token, read, "", "", "").Body.String(), secret)
	updatePolicy(3, true, 2)
	assert.NotContains(t, send("GET", "/raw?raw=1", token, read, "", "", "").Body.String(), secret)
	updatePolicy(4, false, 2)
	assert.NotContains(t, send("GET", "/raw", token, read, "", "", "").Body.String(), secret)
	row.RequestID = "queued"
	require.NoError(t, row.SealPayload(&model.RelayTracePayload{RequestBody: secret}))
	require.NoError(t, model.StoreRelayTraces(t.Context(), []model.RelayTrace{row}))
	var queued model.RelayTrace
	require.NoError(t, model.DB.Where("request_id = ?", row.RequestID).Take(&queued).Error)
	assert.Empty(t, queued.Encrypted)
	assert.Equal(t, 200, send("POST", "/close", token, read, "", "", "").Code)
	assert.Equal(t, 403, send("GET", "/trace1", token, read, "", "", "").Code)
	view := unlock()
	require.NoError(t, model.DB.Model(&model.AuthFlow{}).Where("user_id = ?", root.Id).Update("expires_at", time.Now().Add(-time.Minute)).Error)
	assert.Equal(t, 403, send("GET", "/trace1", token, view, "", "", "").Code)
	current := unlock()
	require.NoError(t, model.DB.Model(&model.User{}).Where("id = ?", root.Id).Update("role", common.RoleAdminUser).Error)
	assert.Equal(t, 403, send("GET", "/trace1", token, current, "", "", "").Code)
	require.NoError(t, model.DB.Model(&model.User{}).Where("id = ?", root.Id).Update("role", common.RoleRootUser).Error)
	require.NoError(t, model.DB.Model(&model.UserSession{}).Where("sid = ?", identity.SessionID).Update("status", model.UserSessionStatusRevoked).Error)
	assert.Contains(t, []int{401, 403}, send("GET", "/trace1", token, current, "", "", "").Code)
	var entries []model.AuditLog
	require.NoError(t, model.LOG_DB.Find(&entries).Error)
	require.NotEmpty(t, entries)
	raw, err := common.Marshal(entries)
	require.NoError(t, err)
	for _, action := range []string{"channel.trace.open", "channel.trace.read", "channel.trace.close", "channel.trace.denied", "channel.trace.configure"} {
		assert.Contains(t, string(raw), action)
	}
	for _, s := range []string{secret, token, read, proof, pat} {
		assert.NotContains(t, string(raw), s)
	}
}
