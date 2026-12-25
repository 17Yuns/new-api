package controller

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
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
