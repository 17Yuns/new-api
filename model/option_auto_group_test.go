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
	require.NoError(t, db.AutoMigrate(&Option{}, &User{}, &SystemTask{}))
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

	// A legacy replacement also resets omitted top-up ratios and survives reload.
	require.NoError(t, UpdateOption("TopupGroupRatio", `{"default":1.1}`))
	require.NoError(t, LoadOptionsFromDatabase())
	assert.Equal(t, 1.1, common.GetTopupGroupRatio("default"))
	assert.Equal(t, 1.0, common.GetTopupGroupRatio("vip"))
	assert.Equal(t, 0.8, ratio_setting.GetUserGroupDiscountRatio("vip"))
	assert.Error(t, UpdateOption("TopupGroupRatio", `{"not-a-member":2}`))
	assert.Equal(t, 1.1, common.GetTopupGroupRatio("default"))
	require.NoError(t, UpdateOptionsBulk(map[string]string{
		"GroupRatio":                     `{"default":1,"new":1.3}`,
		ratio_setting.UserGroupOptionKey: `{"default":{"discount_ratio":1},"vip":{"discount_ratio":0.8,"topup_ratio":0.7,"default_pricing_group":"new"}}`,
	}))
	assert.Equal(t, 1.04, ratio_setting.ResolveGroupRatio("vip", "new").EffectiveRatio)
	assert.Error(t, UpdateOptionsBulk(map[string]string{
		"GroupRatio":                     `{"default":1}`,
		ratio_setting.UserGroupOptionKey: ratio_setting.UserGroups2JSONString(),
	}))
	assert.True(t, ratio_setting.ContainsGroupRatio("new"))
	// Fail the second write. Neither the first row nor memory may change.
	const callback = "test:fail_user_group_save"
	require.NoError(t, db.Callback().Update().Before("gorm:update").Register(callback, func(tx *gorm.DB) {
		if row, ok := tx.Statement.Dest.(*Option); ok && row.Key == ratio_setting.UserGroupOptionKey {
			tx.AddError(gorm.ErrInvalidTransaction)
		}
	}))
	assert.ErrorIs(t, UpdateOption("TopupGroupRatio", `{"vip":0.4}`), gorm.ErrInvalidTransaction)
	assert.Equal(t, 0.7, common.GetTopupGroupRatio("vip"))
	var legacy Option
	require.NoError(t, db.Where(Option{Key: "TopupGroupRatio"}).Take(&legacy).Error)
	assert.JSONEq(t, `{"default":1,"vip":0.7}`, legacy.Value)
	require.NoError(t, db.Callback().Update().Remove(callback))
	require.NoError(t, db.Migrator().DropTable(&Option{}))
	assert.Error(t, UpdateOption("GroupRatio", `{"default":10}`))
	assert.Equal(t, 1.0, ratio_setting.GetGroupRatio("default"))
}
