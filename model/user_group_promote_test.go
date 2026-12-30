package model

import (
	"context"
	"fmt"
	"net"
	"os"
	"sync"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/alicebob/miniredis/v2"
	"github.com/glebarez/sqlite"
	"github.com/go-redis/redis/v8"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/schema"
)

func usePromotionRules(t *testing.T, rules string) {
	t.Helper()
	original := ratio_setting.GetUserGroupsCopy()
	topupRatios := common.GetTopupGroupRatioCopy()
	unit, batch := common.QuotaPerUnit, common.BatchUpdateEnabled
	t.Cleanup(func() {
		common.QuotaPerUnit, common.BatchUpdateEnabled = unit, batch
		require.NoError(t, ratio_setting.UpdateUserGroupsFromMap(original))
		common.UpdateTopupGroupRatioFromMap(topupRatios)
	})
	common.QuotaPerUnit, common.BatchUpdateEnabled = 500000, false
	require.NoError(t, ratio_setting.UpdateUserGroupsByJSONString(rules))
}

func usePromotionDB(t *testing.T, dialect string) {
	t.Helper()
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
	db, err := gorm.Open(driver, &gorm.Config{NamingStrategy: schema.NamingStrategy{TablePrefix: "promotion_test_"}})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	oldDB, oldLogDB, oldRedis := DB, LOG_DB, common.RedisEnabled
	oldMain, oldLog := common.MainDatabaseType(), common.LogDatabaseType()
	DB, LOG_DB, common.RedisEnabled = db, db, false
	common.SetDatabaseTypes(common.DatabaseType(dialect), common.DatabaseType(dialect))
	initCol()
	t.Cleanup(func() {
		DB, LOG_DB, common.RedisEnabled = oldDB, oldLogDB, oldRedis
		common.SetDatabaseTypes(oldMain, oldLog)
		initCol()
		assert.NoError(t, sqlDB.Close())
	})
	for _, table := range []any{&User{}, &TopUp{}, &Log{}} {
		require.NoError(t, db.Migrator().CreateTable(table))
		t.Cleanup(func() { assert.NoError(t, db.Migrator().DropTable(table)) })
	}
	query := "SELECT version()"
	if dialect == "sqlite" {
		query = "SELECT sqlite_version()"
	}
	var version string
	require.NoError(t, db.Raw(query).Scan(&version).Error)
	t.Logf("%s %s", dialect, version)
}

func TestAutoPromoteUserGroupDatabaseMatrix(t *testing.T) {
	usePromotionRules(t, `{
		"default":{"discount_ratio":1},"partner":{"discount_ratio":1},
		"silver":{"description":"Silver","discount_ratio":0.9,"badge":{"icon":"star"},
			"auto_promote":{"enabled":true,"priority":1,"min_used_quota":0.25,"min_request_count":3,"min_topup_amount":10}},
		"gold":{"description":"Gold","discount_ratio":0.8,
			"auto_promote":{"enabled":true,"priority":2,"min_aff_count":4,"allowed_source_groups":["silver"]}}
	}`)
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			usePromotionDB(t, dialect)
			user := User{Username: "member", AffCode: "member", Group: "default", Status: common.UserStatusEnabled,
				UsedQuota: 125000, RequestCount: 3, AffCount: 2}
			require.NoError(t, DB.Create(&user).Error)
			require.NoError(t, DB.Create(&[]TopUp{
				{TradeNo: "one", UserId: user.Id, Amount: 7, Money: 100, Status: common.TopUpStatusSuccess},
				{TradeNo: "pending", UserId: user.Id, Amount: 30, Status: common.TopUpStatusPending},
				{TradeNo: "failed", UserId: user.Id, Amount: 30, Status: common.TopUpStatusFailed},
			}).Error)
			changed, _, _, err := CheckAndPromoteUserGroup(user.Id)
			require.NoError(t, err)
			assert.False(t, changed)
			require.NoError(t, DB.Create(&[]TopUp{
				{TradeNo: "two", UserId: user.Id, FractionalUnits: new(2.75), CreditQuota: new(1375000), Status: common.TopUpStatusSuccess},
				{TradeNo: "three", UserId: user.Id, FractionalUnits: new(0.25), CreditQuota: new(125000), Status: common.TopUpStatusSuccess},
			}).Error)
			changed, from, to, err := CheckAndPromoteUserGroup(user.Id)
			require.NoError(t, err)
			require.True(t, changed)
			assert.Equal(t, "default", from)
			assert.Equal(t, "silver", to)
			changed, _, _, err = CheckAndPromoteUserGroup(user.Id)
			require.NoError(t, err)
			assert.False(t, changed)
			var logs []Log
			require.NoError(t, LOG_DB.Where("user_id = ? AND type = ?", user.Id, LogTypeSystem).Find(&logs).Error)
			require.Len(t, logs, 1)
			assert.Equal(t, "User group auto-promoted from default to silver", logs[0].Content)
			assert.Contains(t, logs[0].Other, "User group auto-promoted from {{from}} to {{to}}")

			require.NoError(t, DB.Model(&user).Update("aff_count", 4).Error)
			status, err := GetUserGroupPromotionStatus(user.Id)
			require.NoError(t, err)
			assert.True(t, status.Promoted)
			assert.Equal(t, "gold", status.CurrentGroup)
			assert.Equal(t, 0.25, status.Metrics.UsedQuotaUSD)
			assert.Equal(t, 10.0, status.Metrics.TopupAmount)
			assert.Equal(t, 3, status.Metrics.RequestCount)
			assert.Equal(t, 4, status.Metrics.AffCount)
			require.Len(t, status.Tiers, 2)
			assert.Equal(t, "silver", status.Tiers[0].Name)
			assert.Equal(t, &ratio_setting.UserGroupBadge{Icon: "star"}, status.Tiers[0].Badge)
			assert.False(t, status.Tiers[0].EligibleFromCurrent)
			assert.True(t, status.Tiers[0].Qualified)
			assert.Equal(t, "gold", status.Tiers[1].Name)
			assert.False(t, status.Tiers[1].EligibleFromCurrent)
			assert.True(t, status.Tiers[1].Qualified)

			// Qualifying users on both sides of the batch boundary, plus a manual
			// group, a disabled user and a user with only pending credit.
			users := make([]User, 201)
			for i := range users {
				name := fmt.Sprintf("batch-%d", i)
				users[i] = User{Username: name, AffCode: name, Group: "default", Status: common.UserStatusEnabled, UsedQuota: 125000, RequestCount: 3}
			}
			users[2].Status = common.UserStatusDisabled
			require.NoError(t, DB.CreateInBatches(&users, 50).Error)
			for _, i := range []int{0, 1, 2, 3, 200} {
				state := common.TopUpStatusSuccess
				if i == 3 {
					state = common.TopUpStatusPending
				}
				order := TopUp{TradeNo: users[i].Username, UserId: users[i].Id, Amount: 10, Status: state}
				if i == 200 {
					order.Amount, order.FractionalUnits, order.CreditQuota = 0, new(10.25), new(5125000)
				}
				require.NoError(t, DB.Create(&order).Error)
			}
			// A manual assignment arriving after a batch read must win even when
			// the previous group and successful top-ups qualified for silver.
			require.NoError(t, DB.Model(&User{}).Where("id = ?", users[1].Id).Update(commonGroupCol, "partner").Error)
			changed, _, _, err = applyUserPromotion(&users[1], 10, ratio_setting.GetUserGroupsCopy())
			require.NoError(t, err)
			assert.False(t, changed)
			for _, id := range []int{users[1].Id, users[2].Id, users[200].Id + 1} {
				changed, _, _, err := CheckAndPromoteUserGroup(id)
				require.NoError(t, err)
				assert.False(t, changed)
			}
			checked, promoted, err := EvaluateAllUsersAutoPromotion()
			require.NoError(t, err)
			assert.Equal(t, 201, checked)
			assert.Equal(t, 2, promoted)
			for i, want := range map[int]string{0: "silver", 1: "partner", 2: "default", 3: "default", 200: "silver"} {
				got, err := GetUserGroup(users[i].Id, true)
				require.NoError(t, err)
				assert.Equal(t, want, got)
			}
			checked, promoted, err = EvaluateAllUsersAutoPromotion()
			require.NoError(t, err)
			assert.Equal(t, 201, checked)
			assert.Zero(t, promoted)
			var manualLogs int64
			require.NoError(t, LOG_DB.Model(&Log{}).Where("user_id = ? AND type = ?", users[1].Id, LogTypeSystem).Count(&manualLogs).Error)
			assert.Zero(t, manualLogs)
		})
	}
}

func TestAutoPromoteDisabled(t *testing.T) {
	truncateTables(t)
	usePromotionRules(t, `{"default":{"discount_ratio":1},"vip":{"discount_ratio":0.8,"auto_promote":{"enabled":false,"min_topup_amount":1}}}`)
	common.QuotaPerUnit = 0
	user := User{Username: "member", AffCode: "member", Group: "default", Status: common.UserStatusEnabled, UsedQuota: 250000}
	require.NoError(t, DB.Create(&user).Error)
	require.NoError(t, DB.Create(&TopUp{UserId: user.Id, TradeNo: "unrestricted", Amount: 7, Status: common.TopUpStatusSuccess}).Error)
	checked, promoted, err := EvaluateAllUsersAutoPromotion()
	require.NoError(t, err)
	assert.Zero(t, checked)
	assert.Zero(t, promoted)
	status, err := GetUserGroupPromotionStatus(user.Id)
	require.NoError(t, err)
	assert.False(t, status.Promoted)
	assert.Equal(t, "default", status.CurrentGroup)
	assert.Equal(t, 0.5, status.Metrics.UsedQuotaUSD)
	assert.Equal(t, 7.0, status.Metrics.TopupAmount)
	assert.Equal(t, []ratio_setting.AutoPromoteTierStatus{}, status.Tiers)
}

func TestAutoPromoteUserGroupHooks(t *testing.T) {
	truncateTables(t)
	usePromotionRules(t, `{"default":{"discount_ratio":1},"vip":{"discount_ratio":0.8,"auto_promote":{"enabled":true,"match_mode":"any",
		"min_request_count":1,"min_used_quota":0.01,"min_aff_count":1,"min_topup_amount":5}}}`)
	for _, name := range []string{"direct", "request", "batch", "invite", "manual",
		PaymentProviderEpay, PaymentProviderStripe, PaymentProviderCreem, PaymentProviderWaffo, PaymentProviderWaffoPancake} {
		t.Run(name, func(t *testing.T) {
			user := User{Username: name, AffCode: name, Group: "default", Status: common.UserStatusEnabled}
			require.NoError(t, DB.Create(&user).Error)
			switch name {
			case "direct":
				UpdateUserUsedQuota(user.Id, 5000)
			case "request":
				UpdateUserUsedQuotaAndRequestCount(user.Id, 0)
			case "batch":
				resetBatchUpdateTestState(t)
				common.BatchUpdateEnabled = true
				UpdateUserUsedQuota(user.Id, 5000)
				require.NoError(t, batchUpdate())
			case "invite":
				require.NoError(t, inviteUser(user.Id))
			default:
				order := TopUp{UserId: user.Id, Amount: 5, Money: 5, TradeNo: "promotion-" + name, Status: common.TopUpStatusPending, PaymentProvider: name}
				require.NoError(t, DB.Create(&order).Error)
				switch name {
				case "manual":
					require.NoError(t, ManualCompleteTopUp(order.TradeNo, ""))
				case PaymentProviderEpay:
					done, err := RechargeEpay(order.TradeNo, "", "")
					require.NoError(t, err)
					assert.False(t, done)
				case PaymentProviderStripe:
					require.NoError(t, Recharge(order.TradeNo, "", ""))
				case PaymentProviderCreem:
					require.NoError(t, RechargeCreem(order.TradeNo, "", "", ""))
				case PaymentProviderWaffo:
					require.NoError(t, RechargeWaffo(order.TradeNo, ""))
				case PaymentProviderWaffoPancake:
					require.NoError(t, RechargeWaffoPancake(order.TradeNo))
				}
			}
			// A synchronous check waits for the hook. The hook must have already
			// made the change, so this second check cannot claim the promotion.
			changed, _, _, err := CheckAndPromoteUserGroup(user.Id)
			require.NoError(t, err)
			assert.False(t, changed)
			got, err := GetUserGroup(user.Id, true)
			require.NoError(t, err)
			assert.Equal(t, "vip", got)
		})
	}
}

func TestAutoPromoteUserGroupConcurrentCache(t *testing.T) {
	truncateTables(t)
	usePromotionRules(t, `{"default":{"discount_ratio":1},"vip":{"discount_ratio":0.8,"auto_promote":{"enabled":true,"min_request_count":1}}}`)
	// Exercise the Redis commands in process without requiring a TCP connection.
	server := miniredis.RunT(t)
	previous, enabled := common.RDB, common.RedisEnabled
	common.RedisEnabled = true
	common.RDB = redis.NewClient(&redis.Options{Dialer: func(context.Context, string, string) (net.Conn, error) {
		client, peer := net.Pipe()
		server.Server().ServeConn(peer)
		return client, nil
	}})
	t.Cleanup(func() {
		assert.NoError(t, common.RDB.Close())
		common.RDB, common.RedisEnabled = previous, enabled
	})
	user := User{Username: "concurrent", AffCode: "concurrent", Group: "default", Status: common.UserStatusEnabled, AuthVersion: 1, Quota: 100, RequestCount: 1}
	require.NoError(t, DB.Create(&user).Error)
	require.NoError(t, populateUserCache(user))
	require.NoError(t, cacheDecrUserQuota(user.Id, 25))
	var wg sync.WaitGroup
	var promoted [2]bool
	var errs [2]error
	for i := range promoted {
		wg.Go(func() { promoted[i], _, _, errs[i] = CheckAndPromoteUserGroup(user.Id) })
	}
	wg.Wait()
	require.NoError(t, errs[0])
	require.NoError(t, errs[1])
	assert.NotEqual(t, promoted[0], promoted[1])
	cached, err := cacheGetUserBase(user.Id)
	require.NoError(t, err)
	assert.Equal(t, "vip", cached.Group)
	assert.Equal(t, 75, cached.Quota)
	var count int64
	require.NoError(t, LOG_DB.Model(&Log{}).Where("user_id = ? AND type = ?", user.Id, LogTypeSystem).Count(&count).Error)
	assert.EqualValues(t, 1, count)
}
