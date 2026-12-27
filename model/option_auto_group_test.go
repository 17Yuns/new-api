package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestValidateOptionValueRejectsInvalidMaxTokenAutoGroups(t *testing.T) {
	for _, value := range []string{"", "0", "-1", "1.5", "invalid"} {
		t.Run(value, func(t *testing.T) {
			assert.Error(t, validateOptionValue("MaxTokenAutoGroups", value))
		})
	}
	require.NoError(t, validateOptionValue("MaxTokenAutoGroups", "999999"))
}

func TestValidateOptionValueRejectsSystemTaskRetentionBelowOneDay(t *testing.T) {
	for _, value := range []string{"", "0", "-1", "1.5", "invalid"} {
		t.Run(value, func(t *testing.T) {
			assert.Error(t, validateOptionValue("system_task_setting.retention_days", value))
		})
	}
	require.NoError(t, validateOptionValue("system_task_setting.retention_days", "1"))
	require.NoError(t, validateOptionValue("system_task_setting.retention_days", "30"))
}

func TestEnsureUserGroupsBootstrappedLegacySafeAndIdempotent(t *testing.T) {
	origDB := DB
	origGroupCol := commonGroupCol
	origUserGroups := ratio_setting.UserGroups2JSONString()
	origGroupRatio := ratio_setting.GroupRatio2JSONString()
	origTopup := common.TopupGroupRatio2JSONString()
	t.Cleanup(func() {
		DB = origDB
		commonGroupCol = origGroupCol
		require.NoError(t, ratio_setting.UpdateUserGroupsByJSONString(origUserGroups))
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(origGroupRatio))
		require.NoError(t, common.UpdateTopupGroupRatioByJSONString(origTopup))
	})

	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&Option{}, &User{}))
	DB = db
	commonGroupCol = "`group`"

	// Simulate legacy DB with an existing GroupRatio option and a user in "vip"
	require.NoError(t, db.Create(&Option{Key: "GroupRatio", Value: `{"default":1,"vip":0.8,"claude":1.3}`}).Error)
	require.NoError(t, db.Create(&Option{Key: "TopupGroupRatio", Value: `{"default":1,"vip":0.9}`}).Error)
	require.NoError(t, db.Create(&User{Username: "legacy-vip", Password: "password123", Group: "vip"}).Error)

	InitOptionMap()

	vipCfg, ok := ratio_setting.GetUserGroupConfig("vip")
	require.True(t, ok)
	// Legacy bootstrap MUST set discount_ratio=1 to prevent silent double-discounting.
	assert.Equal(t, 1.0, vipCfg.DiscountRatio)
	assert.Equal(t, 0.9, vipCfg.TopupRatio)
	assert.Equal(t, "vip", vipCfg.DefaultPricingGroup)

	// Re-running InitOptionMap must be idempotent and preserve admin edits.
	require.NoError(t, UpdateOption(ratio_setting.UserGroupOptionKey, `{"default":{"description":"Default","discount_ratio":1,"topup_ratio":1,"default_pricing_group":"default"},"vip":{"description":"VIP","discount_ratio":0.8,"topup_ratio":0.9,"default_pricing_group":"default"}}`))
	InitOptionMap()
	vipCfgAfter, ok := ratio_setting.GetUserGroupConfig("vip")
	require.True(t, ok)
	assert.Equal(t, 0.8, vipCfgAfter.DiscountRatio)
	assert.Equal(t, "default", vipCfgAfter.DefaultPricingGroup)
}
