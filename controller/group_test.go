package controller

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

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
	require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(`{"default":"Default","claude":"Claude"}`))
	require.NoError(t, ratio_setting.UpdateGroupGroupRatioByJSONString(`{}`))
	require.NoError(t, ratio_setting.UpdateUserGroupsByJSONString(`{
		"default":{"description":"Default tier","discount_ratio":1,"topup_ratio":1,"default_pricing_group":"default"},
		"vip":{"description":"VIP tier","discount_ratio":0.8,"topup_ratio":0.95,"default_pricing_group":"claude","extra_pricing_groups":["claude_private"]}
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

	// 3. Default pricing group resolution + visibility separation.
	resolvedDefault, ok := service.ResolveDefaultPricingGroup("vip")
	require.True(t, ok)
	assert.Equal(t, "claude", resolvedDefault)
	vipUsable := service.GetUserUsableGroups("vip")
	assert.Contains(t, vipUsable, "claude_private")
	assert.NotContains(t, vipUsable, "vip")
	defaultUsable := service.GetUserUsableGroups("default")
	assert.NotContains(t, defaultUsable, "claude_private")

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
		Success           bool               `json:"success"`
		GroupRatio        map[string]float64 `json:"group_ratio"`
		BaseGroupRatio    map[string]float64 `json:"base_group_ratio"`
		UserGroup         string             `json:"user_group"`
		UserGroupDiscount float64            `json:"user_group_discount"`
	}
	require.NoError(t, common.Unmarshal(recPricing.Body.Bytes(), &pricingResp))
	require.True(t, pricingResp.Success)
	assert.Equal(t, 1.04, pricingResp.GroupRatio["claude"])
	assert.Equal(t, 1.3, pricingResp.BaseGroupRatio["claude"])
	assert.Equal(t, 0.8, pricingResp.GroupRatio["default"])
	assert.Equal(t, "vip", pricingResp.UserGroup)
	assert.Equal(t, 0.8, pricingResp.UserGroupDiscount)
	_, hasGhostVip := pricingResp.GroupRatio["vip"]
	assert.False(t, hasGhostVip)
}
