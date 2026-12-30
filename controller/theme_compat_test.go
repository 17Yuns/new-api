package controller

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestUpdateOptionRejectsRetiredFrontendTheme(t *testing.T) {
	response := httptest.NewRecorder()
	context, _ := gin.CreateTestContext(response)
	context.Request = httptest.NewRequest(
		http.MethodPut,
		"/api/option/",
		strings.NewReader(`{"key":"theme.frontend","value":"classic"}`),
	)

	UpdateOption(context)

	assert.Equal(t, http.StatusOK, response.Code)
	assert.JSONEq(t, `{"success":false,"message":"The Classic frontend has been removed. The theme can only be set to default","message_key":"The Classic frontend has been removed. The theme can only be set to default"}`, response.Body.String())
}

func TestGetStatusAdvertisesDefaultDashboard(t *testing.T) {
	previousMap := common.OptionMap
	common.OptionMap = map[string]string{}
	t.Cleanup(func() { common.OptionMap = previousMap })
	response := httptest.NewRecorder()
	context, _ := gin.CreateTestContext(response)
	context.Request = httptest.NewRequest(http.MethodGet, "/api/status", nil)

	GetStatus(context)

	var payload struct {
		Success bool           `json:"success"`
		Data    map[string]any `json:"data"`
	}
	require.NoError(t, common.Unmarshal(response.Body.Bytes(), &payload))
	assert.True(t, payload.Success)
	assert.Equal(t, "default", payload.Data["theme"])
}

func TestStatusHonorsStoredDisplayTypeBeforeLegacySwitch(t *testing.T) {
	oldDB, oldLog, oldRedis := model.DB, model.LOG_DB, common.RedisEnabled
	oldMain, oldLogType := common.MainDatabaseType(), common.LogDatabaseType()
	oldMap, oldDisplay := common.OptionMap, operation_setting.GetQuotaDisplayType()
	t.Cleanup(func() {
		model.DB, model.LOG_DB, common.RedisEnabled = oldDB, oldLog, oldRedis
		common.SetDatabaseTypes(oldMain, oldLogType)
		common.OptionMap = oldMap
		operation_setting.GetGeneralSetting().QuotaDisplayType = oldDisplay
	})
	common.OptionMap = map[string]string{}
	db := openTokenControllerTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.Option{}))
	const displayKey = "general_setting.quota_display_type"
	for _, tc := range []struct {
		modern, legacy, want string
	}{
		{"CNY", "true", "CNY"},
		{"CUSTOM", "false", "CUSTOM"},
		{"TOKENS", "true", "TOKENS"},
		{"", "true", "USD"},
		{"", "false", "TOKENS"},
	} {
		if tc.modern == "" {
			require.NoError(t, db.Delete(&model.Option{Key: displayKey}).Error)
		} else {
			require.NoError(t, db.Save(&model.Option{Key: displayKey, Value: tc.modern}).Error)
		}
		require.NoError(t, db.Save(&model.Option{Key: "DisplayInCurrencyEnabled", Value: tc.legacy}).Error)
		require.NoError(t, model.LoadOptionsFromDatabase())
		response := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(response)
		c.Request = httptest.NewRequest(http.MethodGet, "/api/status", nil)
		GetStatus(c)
		var payload struct {
			Data map[string]any `json:"data"`
		}
		require.NoError(t, common.Unmarshal(response.Body.Bytes(), &payload))
		assert.Equal(t, tc.want, payload.Data["quota_display_type"])
		assert.Equal(t, tc.want != "TOKENS", payload.Data["display_in_currency"])
		assert.Equal(t, tc.want, common.OptionMap[displayKey])
	}
}
