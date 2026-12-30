package controller

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestUserGroupPromotionEndpoints(t *testing.T) {
	gin.SetMode(gin.TestMode)
	initModelListColumnNames(t)
	db := setupManageUserTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.TopUp{}))
	original := ratio_setting.GetUserGroupsCopy()
	unit := common.QuotaPerUnit
	t.Cleanup(func() {
		common.QuotaPerUnit = unit
		require.NoError(t, ratio_setting.UpdateUserGroupsFromMap(original))
	})
	common.QuotaPerUnit = 500000
	require.NoError(t, ratio_setting.UpdateUserGroupsByJSONString(`{
		"default":{"discount_ratio":1},
		"vip":{"description":"VIP","discount_ratio":0.8,"topup_ratio":0.95,"badge":{"icon":"gem"},
			"auto_promote":{"enabled":true,"min_request_count":2}}
	}`))

	engine := gin.New()
	engine.Use(middleware.RequestId(), middleware.AccessTokenAudit())
	engine.GET("/api/user/self/group_promotion", middleware.DisableCache(), middleware.UserAuth(), GetSelfGroupPromotion)
	engine.POST("/api/user_group/evaluate", middleware.AdminAuth(), middleware.RootAuth(), EvaluateUserGroupAutoPromote)

	users := []model.User{
		{Username: "member", AffCode: "member", Role: common.RoleCommonUser, RequestCount: 2, UsedQuota: 125000, AffCount: 3},
		{Username: "admin", AffCode: "admin", Role: common.RoleAdminUser, RequestCount: 2},
		{Username: "root", AffCode: "root", Role: common.RoleRootUser},
	}
	require.NoError(t, db.Create(&users).Error)
	for _, tc := range []struct {
		method, path, scope string
		user                int
		code                int
	}{
		{http.MethodPost, "/api/user_group/evaluate", "", -1, http.StatusUnauthorized},
		{http.MethodPost, "/api/user_group/evaluate", "option:write", 1, http.StatusForbidden},
		{http.MethodPost, "/api/user_group/evaluate", "group:read", 2, http.StatusForbidden},
		{http.MethodGet, "/api/user/self/group_promotion", "", -1, http.StatusUnauthorized},
		{http.MethodGet, "/api/user/self/group_promotion?user_id=" + strconv.Itoa(users[1].Id), "profile:read", 0, http.StatusOK},
		{http.MethodPost, "/api/user_group/evaluate", "option:write", 2, http.StatusOK},
	} {
		req := httptest.NewRequest(tc.method, tc.path, nil)
		if tc.user >= 0 {
			key, err := common.GenerateRandomCharsKey(43)
			require.NoError(t, err)
			raw := model.AccessTokenPrefix + key
			token := model.UserAccessToken{Name: tc.scope, TokenHash: model.AccessTokenFingerprint(raw), TokenHint: model.AccessTokenHint(raw)}
			require.NoError(t, token.SetScopes([]string{tc.scope}))
			require.NoError(t, model.CreateUserAccessToken(users[tc.user].Id, &token, service.AccessTokenMaxPerUser))
			req.Header.Set("Authorization", "Bearer "+raw)
		}
		rec := httptest.NewRecorder()
		engine.ServeHTTP(rec, req)
		require.Equal(t, tc.code, rec.Code, "%s %s: %s", tc.method, tc.path, rec.Body.String())
		if tc.code != http.StatusOK {
			continue
		}
		if tc.method == http.MethodGet {
			assert.Contains(t, rec.Header().Get("Cache-Control"), "no-store")
			assert.JSONEq(t, `{"success":true,"message":"","data":{
				"current_group":"vip","promoted":true,
				"metrics":{"used_quota_usd":0.25,"topup_amount":0,"request_count":2,"aff_count":3},
				"tiers":[{"name":"vip","description":"VIP","discount_ratio":0.8,"topup_ratio":0.95,
					"badge":{"icon":"gem"},"auto_promote":{"enabled":true,"match_mode":"all","min_request_count":2},
					"eligible_from_current":false,"qualified":true}]
			}}`, rec.Body.String())
		} else {
			assert.JSONEq(t, `{"success":true,"message":"","data":{"checked":3,"promoted":1}}`, rec.Body.String())
		}
	}
	var audits []model.AuditLog
	require.NoError(t, model.LOG_DB.Where("action = ?", "user_group.evaluate_auto_promote").Find(&audits).Error)
	require.Len(t, audits, 1)
	assert.Equal(t, users[2].Id, audits[0].UserId)
	require.NotNil(t, audits[0].Other.Op)
	params, err := common.Marshal(audits[0].Other.Op.Params)
	require.NoError(t, err)
	assert.JSONEq(t, `{"checked":3,"promoted":1}`, string(params))
}

func TestGetUserGroupsIncludesConfiguredIcons(t *testing.T) {
	gin.SetMode(gin.TestMode)

	originalRatios := ratio_setting.GroupRatio2JSONString()
	originalUsable := setting.UserUsableGroups2JSONString()
	originalIcons := setting.GroupIcons2JSONString()
	t.Cleanup(func() {
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(originalRatios))
		require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(originalUsable))
		require.NoError(t, setting.UpdateGroupIconsByJSONString(originalIcons))
	})

	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"claude":1.2}`))
	require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(`{"default":"Default","claude":"Claude direct"}`))
	require.NoError(t, setting.UpdateGroupIconsByJSONString(`{"claude":" Claude.Color ","ignored":"   "}`))

	assert.Equal(t, "Claude.Color", setting.GetGroupIcon("claude"))
	assert.Empty(t, setting.GetGroupIcon("ignored"))
	assert.Error(t, setting.UpdateGroupIconsByJSONString(`not-json`))

	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodGet, "/api/user/groups", nil)

	GetUserGroups(c)

	require.Equal(t, http.StatusOK, rec.Code)
	var resp struct {
		Success bool                      `json:"success"`
		Data    map[string]map[string]any `json:"data"`
	}
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &resp))
	require.True(t, resp.Success)

	assert.Equal(t, "Claude.Color", resp.Data["claude"]["icon"])
	_, hasDefaultIcon := resp.Data["default"]["icon"]
	assert.False(t, hasDefaultIcon)
}

func TestSeparatedUserGroupsAndPricingGroupsEndpoints(t *testing.T) {
	gin.SetMode(gin.TestMode)

	origUserGroups := ratio_setting.UserGroups2JSONString()
	origRatios := ratio_setting.GroupRatio2JSONString()
	origGroupGroupRatio := ratio_setting.GroupGroupRatio2JSONString()
	origUsable := setting.UserUsableGroups2JSONString()
	t.Cleanup(func() {
		require.NoError(t, ratio_setting.UpdateUserGroupsByJSONString(origUserGroups))
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(origRatios))
		require.NoError(t, ratio_setting.UpdateGroupGroupRatioByJSONString(origGroupGroupRatio))
		require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(origUsable))
	})

	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"claude":1.3,"claude_private":1.5}`))
	require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(`{
		"default":"Default","claude":"Claude","auto":"Auto",
		"unmapped_pool":"Unmapped pool","deleted":"Old pool","hidden":"Excluded pool"
	}`))
	require.NoError(t, ratio_setting.UpdateGroupGroupRatioByJSONString(`{}`))
	require.NoError(t, ratio_setting.UpdateUserGroupsByJSONString(`{
		"default":{"description":"Default tier","discount_ratio":1,"topup_ratio":1,"default_pricing_group":"default"},
		"vip":{"description":"VIP tier","discount_ratio":0.8,"topup_ratio":0.95,"default_pricing_group":"claude","extra_pricing_groups":["claude_private"],"excluded_pricing_groups":["hidden"],
			"badge":{"label":"VIP","icon":"Crown","color":"#ABC"},"auto_promote":{"enabled":true,"priority":5,"min_aff_count":2}}
	}`))

	// 1. /api/group/ returns only pricing groups (no user-only "vip").
	recGroups := httptest.NewRecorder()
	cGroups, _ := gin.CreateTestContext(recGroups)
	cGroups.Request = httptest.NewRequest(http.MethodGet, "/api/group/", nil)
	GetGroups(cGroups)
	require.Equal(t, http.StatusOK, recGroups.Code)
	var groupsResp struct {
		Success bool     `json:"success"`
		Data    []string `json:"data"`
	}
	require.NoError(t, common.Unmarshal(recGroups.Body.Bytes(), &groupsResp))
	assert.Equal(t, []string{"claude", "claude_private", "default"}, groupsResp.Data)

	// 2. /api/user_group/ returns structured user groups with "default" first.
	recUserGroups := httptest.NewRecorder()
	cUserGroups, _ := gin.CreateTestContext(recUserGroups)
	cUserGroups.Request = httptest.NewRequest(http.MethodGet, "/api/user_group/", nil)
	GetAdminUserGroups(cUserGroups)
	require.Equal(t, http.StatusOK, recUserGroups.Code)
	var userGroupsResp struct {
		Success bool                 `json:"success"`
		Data    []AdminUserGroupItem `json:"data"`
	}
	require.NoError(t, common.Unmarshal(recUserGroups.Body.Bytes(), &userGroupsResp))
	require.Len(t, userGroupsResp.Data, 2)
	assert.Equal(t, "default", userGroupsResp.Data[0].Name)
	assert.Equal(t, "vip", userGroupsResp.Data[1].Name)
	assert.Equal(t, 0.8, userGroupsResp.Data[1].DiscountRatio)
	assert.Equal(t, "claude", userGroupsResp.Data[1].DefaultPricingGroup)
	assert.Nil(t, userGroupsResp.Data[0].Badge)
	assert.Nil(t, userGroupsResp.Data[0].AutoPromote)
	assert.Equal(t, &ratio_setting.UserGroupBadge{Label: "VIP", Icon: "crown", Color: "#abc"}, userGroupsResp.Data[1].Badge)
	assert.Equal(t, &ratio_setting.UserGroupAutoPromote{Enabled: true, Priority: 5, MatchMode: "all", MinAffCount: 2}, userGroupsResp.Data[1].AutoPromote)

	recStatus := httptest.NewRecorder()
	cStatus, _ := gin.CreateTestContext(recStatus)
	cStatus.Request = httptest.NewRequest(http.MethodGet, "/api/status", nil)
	GetStatus(cStatus)
	require.Equal(t, http.StatusOK, recStatus.Code)
	var public struct {
		Success bool           `json:"success"`
		Data    map[string]any `json:"data"`
	}
	require.NoError(t, common.Unmarshal(recStatus.Body.Bytes(), &public))
	require.True(t, public.Success)
	assert.Equal(t, map[string]any{"vip": map[string]any{"label": "VIP", "icon": "crown", "color": "#abc"}}, public.Data["user_group_badges"])
	assert.NotContains(t, public.Data, "auto_promote")

	// 3. Default pricing group resolution + visibility separation.
	resolvedDefault, ok := service.ResolveDefaultPricingGroup("vip")
	require.True(t, ok)
	assert.Equal(t, "claude", resolvedDefault)
	vipUsable := service.GetUserUsableGroups("vip")
	assert.Contains(t, vipUsable, "claude_private")
	assert.NotContains(t, vipUsable, "vip")
	assert.NotContains(t, vipUsable, "deleted")
	assert.NotContains(t, vipUsable, "unmapped_pool")
	assert.Contains(t, vipUsable, "auto")
	defaultUsable := service.GetUserUsableGroups("default")
	assert.NotContains(t, defaultUsable, "claude_private")

	// Model discovery and subsequent attempts must stay on the selected pool.
	ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
	ctx.Request = httptest.NewRequest(http.MethodGet, "/v1/models", nil)
	common.SetContextKey(ctx, constant.ContextKeyUserGroup, "vip")
	list, err := getModelListGroups(ctx)
	require.NoError(t, err)
	assert.Equal(t, []string{"claude"}, list.ownerGroups)
	common.SetContextKey(ctx, constant.ContextKeyUsingGroup, "claude_private")
	list, err = getModelListGroups(ctx)
	require.NoError(t, err)
	assert.Empty(t, list.tokenGroup)
	assert.Equal(t, []string{"claude_private"}, list.ownerGroups)
	assert.Equal(t, "claude_private", relaycommon.GenRelayInfoOpenAI(ctx, nil).TokenGroup)
	common.SetContextKey(ctx, constant.ContextKeyTokenGroup, "auto")
	assert.Equal(t, "auto", relaycommon.GenRelayInfoOpenAI(ctx, nil).TokenGroup)

	// 4. /api/pricing reflects effective group ratio 1.04 (0.8 x 1.3) and exposes breakdown.
	db := setupModelListControllerTestDB(t)
	require.NoError(t, db.Create(&model.User{
		Id:       2001,
		Username: "vip-pricing-user",
		Password: "password",
		Group:    "vip",
		Status:   common.UserStatusEnabled,
	}).Error)
	recPricing := httptest.NewRecorder()
	cPricing, _ := gin.CreateTestContext(recPricing)
	cPricing.Request = httptest.NewRequest(http.MethodGet, "/api/pricing", nil)
	common.SetContextKey(cPricing, constant.ContextKeyUserGroup, "vip")
	GetPricing(cPricing)
	require.Equal(t, http.StatusOK, recPricing.Code)
	var pricingResp struct {
		Success            bool               `json:"success"`
		GroupRatio         map[string]float64 `json:"group_ratio"`
		BaseGroupRatio     map[string]float64 `json:"base_group_ratio"`
		GroupRatioMode     map[string]string  `json:"group_ratio_mode"`
		UsableGroup        map[string]string  `json:"usable_group"`
		UserGroup          string             `json:"user_group"`
		UserGroupDiscount  float64            `json:"user_group_discount"`
		UserGroupTopupRate float64            `json:"user_group_topup_ratio"`
	}
	require.NoError(t, common.Unmarshal(recPricing.Body.Bytes(), &pricingResp))
	require.True(t, pricingResp.Success)
	assert.Equal(t, 1.04, pricingResp.GroupRatio["claude"])
	assert.Equal(t, 1.3, pricingResp.BaseGroupRatio["claude"])
	assert.Equal(t, 0.8, pricingResp.GroupRatio["default"])
	assert.Equal(t, vipUsable, pricingResp.UsableGroup)
	for _, name := range []string{"unmapped_pool", "deleted"} {
		assert.Equal(t, 0.8, pricingResp.GroupRatio[name])
		assert.Equal(t, 1.0, pricingResp.BaseGroupRatio[name])
		assert.Equal(t, ratio_setting.GroupRatioModeMultiply, pricingResp.GroupRatioMode[name])
	}
	for _, name := range []string{"auto", "hidden"} {
		assert.NotContains(t, pricingResp.GroupRatio, name)
		assert.NotContains(t, pricingResp.BaseGroupRatio, name)
		assert.NotContains(t, pricingResp.GroupRatioMode, name)
	}
	assert.Equal(t, "vip", pricingResp.UserGroup)
	assert.Equal(t, 0.8, pricingResp.UserGroupDiscount)
	assert.Equal(t, 0.95, pricingResp.UserGroupTopupRate)
	_, hasGhostVip := pricingResp.GroupRatio["vip"]
	assert.False(t, hasGhostVip)
}

func TestGroupAccessTopupUnits(t *testing.T) {
	db := setupManageUserTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.TopUp{}))
	unit := common.QuotaPerUnit
	t.Cleanup(func() { common.QuotaPerUnit = unit })
	common.QuotaPerUnit = 100
	require.NoError(t, db.Create(&[]model.TopUp{
		{UserId: 1, TradeNo: "a", Status: common.TopUpStatusSuccess, Amount: 100, Money: 2.25, PaymentProvider: model.PaymentProviderStripe},
		{UserId: 1, TradeNo: "b", Status: common.TopUpStatusSuccess, Amount: 75, PaymentProvider: model.PaymentProviderCreem},
		{UserId: 1, TradeNo: "c", Status: common.TopUpStatusSuccess, Amount: 4},
		{UserId: 1, TradeNo: "d", Status: common.TopUpStatusPending, Amount: 99},
	}).Error)
	quota, role := 0, common.RoleCommonUser
	m, err := model.GetUserGroupAccessMetrics(1, &quota, &role, false, true)
	require.NoError(t, err)
	assert.Equal(t, 7.0, m.TopupAmount)
	rule := ratio_setting.GroupAccessRule{Enabled: true, MinTopupAmount: 7}
	assert.True(t, ratio_setting.EvaluateGroupAccess(rule, true, m).Allowed)
	rule.MinTopupAmount = 7.01
	assert.False(t, ratio_setting.EvaluateGroupAccess(rule, true, m).Allowed)
}

func TestPricingGroupAccessRulesEndToEnd(t *testing.T) {
	gin.SetMode(gin.TestMode)
	initModelListColumnNames(t)
	db := setupManageUserTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.Token{}, &model.Channel{}, &model.Ability{}))

	origRatios := ratio_setting.GroupRatio2JSONString()
	origUsable := setting.UserUsableGroups2JSONString()
	origAuto := setting.AutoGroups2JsonString()
	origRules := ratio_setting.GroupAccessRules2JSONString()
	origUnit := common.QuotaPerUnit
	origDisplayType := operation_setting.GetGeneralSetting().QuotaDisplayType
	t.Cleanup(func() {
		common.QuotaPerUnit = origUnit
		operation_setting.GetGeneralSetting().QuotaDisplayType = origDisplayType
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(origRatios))
		require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(origUsable))
		require.NoError(t, setting.UpdateAutoGroupsByJsonString(origAuto))
		require.NoError(t, ratio_setting.UpdateGroupAccessRulesByJSONString(origRules))
	})

	common.QuotaPerUnit = 500000
	operation_setting.GetGeneralSetting().QuotaDisplayType = operation_setting.QuotaDisplayTypeUSD
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"claude":1.2}`))
	require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(`{"default":"Default","claude":"Claude","auto":"Auto"}`))
	require.NoError(t, setting.UpdateAutoGroupsByJsonString(`["claude","default"]`))
	require.NoError(t, ratio_setting.UpdateGroupAccessRulesByJSONString(`{
		"claude":{"enabled":true,"min_balance":10,"balance_operator":"gt","exempt_admin":true}
	}`))

	lowUser := model.User{
		Username: "low-balance",
		AffCode:  "low-balance",
		Group:    "default",
		Role:     common.RoleCommonUser,
		Status:   common.UserStatusEnabled,
		Quota:    2_500_000, // $5
	}
	adminUser := model.User{
		Username: "zero-admin",
		AffCode:  "zero-admin",
		Group:    "default",
		Role:     common.RoleAdminUser,
		Status:   common.UserStatusEnabled,
		Quota:    0,
	}
	require.NoError(t, db.Create(&lowUser).Error)
	require.NoError(t, db.Create(&adminUser).Error)

	claudeToken := model.Token{
		UserId:         lowUser.Id,
		Key:            "testclaudeaccessrulekey123456",
		Name:           "claude-key",
		Group:          "claude",
		Status:         common.TokenStatusEnabled,
		UnlimitedQuota: true,
	}
	require.NoError(t, db.Create(&claudeToken).Error)

	// 1. TokenAuth blocks locked claude group when balance is $5 (<= $10), with clear unmet requirement message.
	relayEngine := gin.New()
	relayEngine.Use(middleware.I18n())
	relayEngine.POST("/v1/chat/completions", middleware.TokenAuth(), func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	reqBlocked := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", bytes.NewBufferString(`{"model":"claude-3-7-sonnet"}`))
	reqBlocked.Header.Set("Authorization", "Bearer sk-"+claudeToken.Key)
	reqBlocked.Header.Set("Accept-Language", "en")
	recBlocked := httptest.NewRecorder()
	relayEngine.ServeHTTP(recBlocked, reqBlocked)
	require.Equal(t, http.StatusForbidden, recBlocked.Code)
	assert.Contains(t, recBlocked.Body.String(), "claude")
	assert.Contains(t, recBlocked.Body.String(), "$10")
	assert.Contains(t, recBlocked.Body.String(), "$5")

	// 2. GetUserGroups & GetPricing expose locked metadata for low balance user.
	recGroups := httptest.NewRecorder()
	cGroups, _ := gin.CreateTestContext(recGroups)
	cGroups.Request = httptest.NewRequest(http.MethodGet, "/api/user/self/groups", nil)
	cGroups.Set("id", lowUser.Id)
	cGroups.Set("role", lowUser.Role)
	common.SetContextKey(cGroups, constant.ContextKeyUserQuota, lowUser.Quota)
	common.SetContextKey(cGroups, constant.ContextKeyUserRole, lowUser.Role)
	GetUserGroups(cGroups)
	require.Equal(t, http.StatusOK, recGroups.Code)
	var groupsResp struct {
		Success bool `json:"success"`
		Data    map[string]struct {
			Locked bool `json:"locked"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(recGroups.Body.Bytes(), &groupsResp))
	assert.True(t, groupsResp.Data["claude"].Locked)
	assert.False(t, groupsResp.Data["default"].Locked)

	recPricing := httptest.NewRecorder()
	cPricing, _ := gin.CreateTestContext(recPricing)
	cPricing.Request = httptest.NewRequest(http.MethodGet, "/api/pricing", nil)
	cPricing.Set("id", lowUser.Id)
	cPricing.Set("role", lowUser.Role)
	common.SetContextKey(cPricing, constant.ContextKeyUserGroup, lowUser.Group)
	common.SetContextKey(cPricing, constant.ContextKeyUserQuota, lowUser.Quota)
	common.SetContextKey(cPricing, constant.ContextKeyUserRole, lowUser.Role)
	GetPricing(cPricing)
	require.Equal(t, http.StatusOK, recPricing.Code)
	var pricingResp struct {
		Success     bool                                           `json:"success"`
		GroupAccess map[string]ratio_setting.GroupAccessEvalResult `json:"group_access"`
	}
	require.NoError(t, common.Unmarshal(recPricing.Body.Bytes(), &pricingResp))
	require.Contains(t, pricingResp.GroupAccess, "claude")
	assert.False(t, pricingResp.GroupAccess["claude"].Allowed)
	require.Len(t, pricingResp.GroupAccess["claude"].UnmetConditions, 1)
	assert.Equal(t, ratio_setting.GroupAccessMetricBalance, pricingResp.GroupAccess["claude"].UnmetConditions[0].Metric)
	assert.Equal(t, 10.0, pricingResp.GroupAccess["claude"].UnmetConditions[0].Required)
	assert.Equal(t, 5.0, pricingResp.GroupAccess["claude"].UnmetConditions[0].Current)

	// 2b. Playground Distribute rejects locked claude group with 403 and unmet rule message.
	pgEngine := gin.New()
	pgEngine.Use(middleware.I18n(), func(c *gin.Context) {
		c.Set("id", lowUser.Id)
		c.Set("role", lowUser.Role)
		common.SetContextKey(c, constant.ContextKeyUserGroup, lowUser.Group)
		common.SetContextKey(c, constant.ContextKeyUserQuota, lowUser.Quota)
		common.SetContextKey(c, constant.ContextKeyUserRole, lowUser.Role)
		c.Next()
	}, middleware.Distribute())
	pgEngine.POST("/pg/chat/completions", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})
	pgReq := httptest.NewRequest(http.MethodPost, "/pg/chat/completions", bytes.NewBufferString(`{"model":"claude-3-7-sonnet","group":"claude"}`))
	pgReq.Header.Set("Content-Type", "application/json")
	pgReq.Header.Set("Accept-Language", "zh-CN")
	pgRec := httptest.NewRecorder()
	pgEngine.ServeHTTP(pgRec, pgReq)
	require.Equal(t, http.StatusForbidden, pgRec.Code)
	assert.Contains(t, pgRec.Body.String(), "当前不满足分组 claude 的开启资格")

	// 3. Auto group skips locked claude for low-balance user, while admin is exempt.
	cAuto, _ := gin.CreateTestContext(httptest.NewRecorder())
	cAuto.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
	cAuto.Set("id", lowUser.Id)
	common.SetContextKey(cAuto, constant.ContextKeyUserQuota, lowUser.Quota)
	common.SetContextKey(cAuto, constant.ContextKeyUserRole, lowUser.Role)
	assert.Equal(t, []string{"default"}, service.GetRequestAutoGroups(cAuto, "default"))

	cAdminAuto, _ := gin.CreateTestContext(httptest.NewRecorder())
	cAdminAuto.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
	cAdminAuto.Set("id", adminUser.Id)
	common.SetContextKey(cAdminAuto, constant.ContextKeyUserQuota, adminUser.Quota)
	common.SetContextKey(cAdminAuto, constant.ContextKeyUserRole, adminUser.Role)
	assert.Equal(t, []string{"claude", "default"}, service.GetRequestAutoGroups(cAdminAuto, "default"))

	// 4. AddToken rejects selecting a locked group.
	recAddToken := httptest.NewRecorder()
	cAddToken, _ := gin.CreateTestContext(recAddToken)
	cAddToken.Request = httptest.NewRequest(http.MethodPost, "/api/token/", bytes.NewBufferString(`{"name":"new-claude","group":"claude","unlimited_quota":true}`))
	cAddToken.Request.Header.Set("Content-Type", "application/json")
	cAddToken.Set("id", lowUser.Id)
	cAddToken.Set("role", lowUser.Role)
	common.SetContextKey(cAddToken, constant.ContextKeyUserGroup, lowUser.Group)
	common.SetContextKey(cAddToken, constant.ContextKeyUserQuota, lowUser.Quota)
	common.SetContextKey(cAddToken, constant.ContextKeyUserRole, lowUser.Role)
	AddToken(cAddToken)
	var addResp struct {
		Success bool   `json:"success"`
		Message string `json:"message"`
	}
	require.NoError(t, common.Unmarshal(recAddToken.Body.Bytes(), &addResp))
	assert.False(t, addResp.Success)
	assert.Contains(t, addResp.Message, "claude")

	// 5. Topping up above $10 automatically unlocks the exact same token without recreating it.
	require.NoError(t, db.Model(&model.User{}).Where("id = ?", lowUser.Id).Update("quota", 5_500_000).Error)
	reqUnlocked := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", bytes.NewBufferString(`{"model":"claude-3-7-sonnet"}`))
	reqUnlocked.Header.Set("Authorization", "Bearer sk-"+claudeToken.Key)
	recUnlocked := httptest.NewRecorder()
	relayEngine.ServeHTTP(recUnlocked, reqUnlocked)
	require.Equal(t, http.StatusOK, recUnlocked.Code)

	// 6. Dropping balance back below $10 automatically closes access again.
	require.NoError(t, db.Model(&model.User{}).Where("id = ?", lowUser.Id).Update("quota", 4_999_999).Error)
	reqRelocked := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", bytes.NewBufferString(`{"model":"claude-3-7-sonnet"}`))
	reqRelocked.Header.Set("Authorization", "Bearer sk-"+claudeToken.Key)
	reqRelocked.Header.Set("Accept-Language", "zh-CN")
	recRelocked := httptest.NewRecorder()
	relayEngine.ServeHTTP(recRelocked, reqRelocked)
	require.Equal(t, http.StatusForbidden, recRelocked.Code)
	assert.Contains(t, recRelocked.Body.String(), "当前不满足分组 claude 的开启资格")
}

func TestPricingGroupRateLimitOptionsDatabaseMatrix(t *testing.T) {
	for _, d := range []struct{ dialect, env string }{{"sqlite", ""}, {"mysql", "TEST_MYSQL_DSN"}, {"postgres", "TEST_POSTGRES_DSN"}} {
		t.Run(d.dialect, func(t *testing.T) {
			if d.env != "" && os.Getenv(d.env) == "" {
				t.Skipf("%s not configured", d.env)
			}
			db := modelManagementDB(t, d.dialect, os.Getenv(d.env))
			groups := setting.ModelRequestRateLimitGroup
			enabled, minutes := setting.ModelRequestRateLimitEnabled, setting.ModelRequestRateLimitDurationMinutes
			total, success := setting.ModelRequestRateLimitCount, setting.ModelRequestRateLimitSuccessCount
			t.Cleanup(func() {
				setting.ModelRequestRateLimitEnabled, setting.ModelRequestRateLimitDurationMinutes = enabled, minutes
				setting.ModelRequestRateLimitCount, setting.ModelRequestRateLimitSuccessCount = total, success
				setting.ModelRequestRateLimitMutex.Lock()
				setting.ModelRequestRateLimitGroup = groups
				setting.ModelRequestRateLimitMutex.Unlock()
			})
			for _, tc := range []struct {
				key, value string
				invalid    []string
			}{
				{"ModelRequestRateLimitEnabled", "true", []string{"1", "yes"}},
				{"ModelRequestRateLimitDurationMinutes", "4", []string{"0", "1.1", "-1", "9223372036854775807"}},
				{"ModelRequestRateLimitCount", "0", []string{"-1", "NaN"}},
				{"ModelRequestRateLimitSuccessCount", "38", []string{"0", "1.1"}},
				{"ModelRequestRateLimitGroup", `{"premium":[50,12]}`, []string{`{"premium":[null,1]}`, `{"premium":[1]}`, `{"premium":[2,1,4]}`, `{" ":[2,1]}`, `{"premium":[1.1,1]}`, `{"premium":[-1,1]}`, `{"premium":[0,0]}`, "null"}},
			} {
				var response struct{ Success bool }
				modelManagementRequest(t, UpdateOption, http.MethodPut, "/api/option/", OptionUpdateRequest{Key: tc.key, Value: tc.value}, &response)
				require.True(t, response.Success, tc.key)
				for _, bad := range tc.invalid {
					modelManagementRequest(t, UpdateOption, http.MethodPut, "/api/option/", OptionUpdateRequest{Key: tc.key, Value: bad}, &response)
					require.False(t, response.Success, "%s=%s", tc.key, bad)
				}
				var saved model.Option
				require.NoError(t, db.Where(&model.Option{Key: tc.key}).First(&saved).Error)
				assert.Equal(t, tc.value, saved.Value)
			}
			assert.True(t, setting.ModelRequestRateLimitEnabled)
			assert.Equal(t, 4, setting.ModelRequestRateLimitDurationMinutes)
			assert.Zero(t, setting.ModelRequestRateLimitCount)
			assert.Equal(t, 38, setting.ModelRequestRateLimitSuccessCount)
			requests, successes, found := setting.GetGroupRateLimit("premium")
			require.True(t, found)
			assert.Equal(t, 50, requests)
			assert.Equal(t, 12, successes)
		})
	}
}
