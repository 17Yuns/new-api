package model

import (
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

func TestAutoGroupSettingsRecoverLegacyNullAndRejectInvalidUpdates(t *testing.T) {
	previousGroups, previousOptions := setting.AutoGroups2JsonString(), common.OptionMap
	common.OptionMap = make(map[string]string)
	t.Cleanup(func() {
		common.OptionMap = previousOptions
		require.NoError(t, setting.UpdateAutoGroupsByJsonString(previousGroups))
	})
	for _, value := range []string{"<nil>", " null ", ""} {
		require.NoError(t, updateOptionMap("AutoGroups", value))
		assert.Equal(t, "[]", common.OptionMap["AutoGroups"])
		assert.Empty(t, setting.GetAutoGroups())
	}
	const valid = `["premium","default"]`
	require.NoError(t, updateOptionMap("AutoGroups", valid))
	for _, invalid := range []string{"<nil>", "null", "{}", `["vip",null]`, `["vip",1]`} {
		assert.Error(t, UpdateOption("AutoGroups", invalid))
	}
	assert.Error(t, updateOptionMap("AutoGroups", `["vip",1]`))
	assert.Equal(t, valid, common.OptionMap["AutoGroups"])
	assert.Equal(t, []string{"premium", "default"}, setting.GetAutoGroups())
}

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
	origRules := ratio_setting.GroupAccessRules2JSONString()
	t.Cleanup(func() {
		require.NoError(t, ratio_setting.UpdateGroupAccessRulesByJSONString(origRules))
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
	key := ratio_setting.GroupAccessRulesOptionKey
	require.NoError(t, UpdateOption(key, `{"vip":{"enabled":true,"min_balance":1}}`))
	require.Error(t, UpdateOptionsBulk(map[string]string{key: `{"vip":{"enabled":true}}`, "GroupRatio": "{}"}))
	require.NoError(t, ratio_setting.UpdateGroupAccessRulesByJSONString("{}"))
	require.NoError(t, LoadOptionsFromDatabase())
	rule, found := ratio_setting.GetGroupAccessRule("vip")
	require.True(t, found)
	assert.Equal(t, 1.0, rule.MinBalance)
	require.NoError(t, db.Where(Option{Key: key}).Delete(&Option{}).Error)
	require.NoError(t, LoadOptionsFromDatabase())
	assert.Empty(t, ratio_setting.GetGroupAccessRulesCopy())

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

func TestGetUserGroupAccessMetricsTopUpUnits(t *testing.T) {
	origQuotaPerUnit := common.QuotaPerUnit
	t.Cleanup(func() { common.QuotaPerUnit = origQuotaPerUnit })
	common.QuotaPerUnit = 500000

	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			var driver gorm.Dialector
			switch dialect {
			case "sqlite":
				driver = sqlite.Open(":memory:")
			case "mysql":
				dsn := os.Getenv("TEST_MYSQL_DSN")
				if dsn == "" {
					t.Skip("TEST_MYSQL_DSN is not configured")
				}
				driver = mysql.Open(dsn)
			case "postgres":
				dsn := os.Getenv("TEST_POSTGRES_DSN")
				if dsn == "" {
					t.Skip("TEST_POSTGRES_DSN is not configured")
				}
				driver = postgres.Open(dsn)
			}
			db, err := gorm.Open(driver, &gorm.Config{})
			require.NoError(t, err)
			sqlDB, err := db.DB()
			require.NoError(t, err)
			t.Cleanup(func() { assert.NoError(t, sqlDB.Close()) })

			if dialect == "sqlite" {
				require.NoError(t, db.AutoMigrate(&User{}, &TopUp{}))
			} else if !db.Migrator().HasTable(&User{}) || !db.Migrator().HasTable(&TopUp{}) {
				require.NoError(t, db.AutoMigrate(&User{}, &TopUp{}))
			}

			var version string
			query := "SELECT version()"
			if dialect == "sqlite" {
				query = "SELECT sqlite_version()"
			}
			require.NoError(t, db.Raw(query).Scan(&version).Error)
			t.Logf("database version (%s): %s", dialect, version)

			tx := db.Begin()
			require.NoError(t, tx.Error)
			prevDB, prevType := DB, common.MainDatabaseType()
			DB = tx
			common.SetMainDatabaseType(common.DatabaseType(dialect))
			initCol()
			t.Cleanup(func() {
				DB = prevDB
				common.SetMainDatabaseType(prevType)
				initCol()
				_ = tx.Rollback().Error
			})

			user := User{
				Username:     "group_access_topup_test_user",
				Password:     "password123",
				AffCode:      "gatest01",
				Role:         common.RoleCommonUser,
				Status:       common.UserStatusEnabled,
				Group:        "default",
				Quota:        6_000_000,
				UsedQuota:    2_500_000,
				RequestCount: 12,
				AffCount:     3,
			}
			require.NoError(t, tx.Create(&user).Error)

			orders := []TopUp{
				{UserId: user.Id, Amount: 10, Money: 70, TradeNo: "ga-epay-1", PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusSuccess},
				{UserId: user.Id, Amount: 20, Money: 15.5, TradeNo: "ga-stripe-1", PaymentProvider: PaymentProviderStripe, Status: common.TopUpStatusSuccess},
				{UserId: user.Id, Amount: 1_250_000, Money: 2.5, TradeNo: "ga-creem-1", PaymentProvider: PaymentProviderCreem, Status: common.TopUpStatusSuccess},
				{UserId: user.Id, Amount: 0, Money: 99, TradeNo: "ga-sub-0", PaymentProvider: PaymentProviderStripe, Status: common.TopUpStatusSuccess},
				{UserId: user.Id, Amount: 100, Money: 700, TradeNo: "ga-pending-1", PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusPending},
			}
			require.NoError(t, tx.Create(&orders).Error)

			knownQuota, knownRole := user.Quota, user.Role
			metrics, err := GetUserGroupAccessMetrics(user.Id, &knownQuota, &knownRole, true, true)
			require.NoError(t, err)
			assert.Equal(t, int64(6_000_000), metrics.BalanceQuota)
			assert.Equal(t, int64(2_500_000), metrics.UsedQuota)
			assert.Equal(t, 12, metrics.RequestCount)
			assert.Equal(t, 3, metrics.AffCount)
			require.NotNil(t, metrics.TopupQuota)
			assert.Equal(t, "14000000", metrics.TopupQuota.String())
			assert.Equal(t, 28.0, metrics.TopupAmount)

			ruleExact := ratio_setting.GroupAccessRule{Enabled: true, MinTopupAmount: 28}
			assert.True(t, ratio_setting.EvaluateGroupAccess(ruleExact, true, metrics).Allowed)
			ruleHigher := ratio_setting.GroupAccessRule{Enabled: true, MinTopupAmount: 28.000002}
			assert.False(t, ratio_setting.EvaluateGroupAccess(ruleHigher, true, metrics).Allowed)

			// Quota snapshots survive conversion rate changes. Fractional orders
			// use zero legacy units, just like subscription receipts.
			orders = []TopUp{
				{UserId: user.Id, TradeNo: "ga-fraction", FractionalUnits: new(0.25), CreditQuota: new(125000), Status: common.TopUpStatusSuccess},
				{UserId: user.Id, TradeNo: "ga-stripe-snapshot", PaymentProvider: PaymentProviderStripe, Amount: 4, Money: 3.2, CreditQuota: new(800000), Status: common.TopUpStatusSuccess},
				{UserId: user.Id, TradeNo: "ga-pending-snapshot", CreditQuota: new(750000), Status: common.TopUpStatusPending},
			}
			require.NoError(t, tx.Create(&orders).Error)
			metrics, err = GetUserGroupAccessMetrics(user.Id, &knownQuota, &knownRole, false, true)
			require.NoError(t, err)
			require.NotNil(t, metrics.TopupQuota)
			assert.Equal(t, "14925000", metrics.TopupQuota.String())
			assert.Equal(t, 29.85, metrics.TopupAmount)

			require.NoError(t, tx.Create(&TopUp{UserId: user.Id, TradeNo: "ga-invalid", CreditQuota: new(0), Status: common.TopUpStatusSuccess}).Error)
			_, err = GetUserGroupAccessMetrics(user.Id, &knownQuota, &knownRole, false, true)
			assert.ErrorIs(t, err, ErrInvalidTopUpQuota)
		})
	}
}
