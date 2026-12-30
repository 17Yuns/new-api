package model

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/glebarez/sqlite"
	mysqldriver "github.com/go-sql-driver/mysql"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/schema"
)

func seedSubscriptionResetPlan(t *testing.T, plan *SubscriptionPlan) {
	t.Helper()
	require.NoError(t, DB.Create(plan).Error)
}

func seedSubscriptionResetSub(t *testing.T, sub *UserSubscription) {
	t.Helper()
	require.NoError(t, DB.Create(sub).Error)
}

func getSubscriptionResetSub(t *testing.T, id int) UserSubscription {
	t.Helper()
	var sub UserSubscription
	require.NoError(t, DB.Where("id = ?", id).First(&sub).Error)
	return sub
}

func TestRefundSubscriptionPreConsumeDatabaseMatrix(t *testing.T) {
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			var driver gorm.Dialector
			switch dialect {
			case "sqlite":
				// Use separate connections to a WAL file, with the production transaction mode.
				driver = sqlite.Open(filepath.Join(t.TempDir(), "refund.db") + "?_pragma=busy_timeout(1000)&_pragma=journal_mode(WAL)&_txlock=immediate")
			case "mysql":
				dsn := os.Getenv("TEST_MYSQL_DSN")
				if dsn == "" {
					t.Skip("TEST_MYSQL_DSN not configured")
				}
				driver = mysql.Open(dsn)
			case "postgres":
				dsn := os.Getenv("TEST_POSTGRES_DSN")
				if dsn == "" {
					t.Skip("TEST_POSTGRES_DSN not configured")
				}
				driver = postgres.Open(dsn)
			}
			db, err := gorm.Open(driver, &gorm.Config{NamingStrategy: schema.NamingStrategy{TablePrefix: "refund_test_"}})
			require.NoError(t, err)
			pool, err := db.DB()
			require.NoError(t, err)
			previousDB, previousType := DB, common.MainDatabaseType()
			DB = db
			common.SetMainDatabaseType(common.DatabaseType(dialect))
			t.Cleanup(func() {
				DB = previousDB
				common.SetMainDatabaseType(previousType)
				assert.NoError(t, db.Migrator().DropTable(&SubscriptionPreConsumeRecord{}, &UserSubscription{}))
				assert.NoError(t, pool.Close())
			})
			require.NoError(t, db.AutoMigrate(&UserSubscription{}, &SubscriptionPreConsumeRecord{}))
			sub := UserSubscription{UserId: 1, AmountTotal: 100, AmountUsed: 70, Status: "active"}
			seedSubscriptionResetSub(t, &sub)
			record := SubscriptionPreConsumeRecord{
				RequestId: "refund-once", UserId: sub.UserId, UserSubscriptionId: sub.Id,
				PreConsumed: 20, Status: "consumed",
			}
			require.NoError(t, db.Create(&record).Error)

			// A failed status write must also roll back the quota adjustment.
			writeErr := errors.New("refund status write failed")
			failStatus := true
			require.NoError(t, db.Callback().Update().Before("gorm:update").Register("fail_refund_status", func(tx *gorm.DB) {
				if _, ok := tx.Statement.Model.(*SubscriptionPreConsumeRecord); ok && failStatus {
					tx.AddError(writeErr)
				}
			}))
			require.ErrorIs(t, RefundSubscriptionPreConsume(record.RequestId), writeErr)
			assert.EqualValues(t, 70, getSubscriptionResetSub(t, sub.Id).AmountUsed)
			require.NoError(t, db.First(&record, record.Id).Error)
			assert.Equal(t, "consumed", record.Status)

			failStatus = false
			// SQLite's immediate transactions already serialize writers at BEGIN.
			var firstRead <-chan struct{}
			if dialect != "sqlite" {
				firstRead = holdFirstRefundAfterRead(t, db)
			}
			firstDone := make(chan error, 1)
			go func() { firstDone <- RefundSubscriptionPreConsume(record.RequestId) }()
			if firstRead != nil {
				select {
				case <-firstRead:
				case err := <-firstDone:
					require.NoError(t, err)
					t.Fatal("first refund finished without reading the pre-consumption record")
				}
			}
			secondErr := RefundSubscriptionPreConsume(record.RequestId)
			require.NoError(t, <-firstDone)
			if dialect == "sqlite" {
				require.NoError(t, secondErr)
			} else {
				// Retry the blocked refund after the lock holder commits.
				assert.Error(t, secondErr)
				require.NoError(t, RefundSubscriptionPreConsume(record.RequestId))
			}
			assert.EqualValues(t, 50, getSubscriptionResetSub(t, sub.Id).AmountUsed)
			require.NoError(t, db.First(&record, record.Id).Error)
			assert.Equal(t, "refunded", record.Status)
		})
	}
}

func holdFirstRefundAfterRead(t *testing.T, db *gorm.DB) <-chan struct{} {
	t.Helper()
	firstRead := make(chan struct{})
	secondRead := make(chan struct{})
	var reads atomic.Int32

	// Bound the competing SELECT on its own connection. Only a database lock
	// timeout proves contention; slow scheduling must never count as success.
	require.NoError(t, db.Callback().Query().Before("gorm:query").Register("limit_refund_lock_wait", func(tx *gorm.DB) {
		if _, ok := tx.Statement.Dest.(*SubscriptionPreConsumeRecord); !ok || reads.Load() != 1 {
			return
		}
		timeoutSQL := "SET LOCAL lock_timeout = '250ms'"
		if common.UsingMainDatabase(common.DatabaseTypeMySQL) {
			timeoutSQL = "SET SESSION innodb_lock_wait_timeout = 1"
		}
		_, err := tx.Statement.ConnPool.ExecContext(tx.Statement.Context, timeoutSQL)
		tx.AddError(err)
	}))
	require.NoError(t, db.Callback().Query().After("gorm:query").Register("hold_first_refund", func(tx *gorm.DB) {
		if _, ok := tx.Statement.Dest.(*SubscriptionPreConsumeRecord); !ok {
			return
		}
		switch reads.Add(1) {
		case 1:
			if tx.Error != nil {
				return
			}
			close(firstRead)
			select {
			case <-secondRead:
			case <-time.After(5 * time.Second):
				tx.AddError(errors.New("second refund did not finish its record query"))
			}
		case 2:
			if common.UsingMainDatabase(common.DatabaseTypeMySQL) {
				var lockErr *mysqldriver.MySQLError
				if assert.ErrorAs(t, tx.Error, &lockErr) {
					assert.EqualValues(t, 1205, lockErr.Number)
				}
			} else {
				var lockErr *pgconn.PgError
				if assert.ErrorAs(t, tx.Error, &lockErr) {
					assert.Equal(t, "55P03", lockErr.Code)
				}
			}
			close(secondRead)
		}
	}))
	return firstRead
}

func TestAdminResetUserSubscriptionsByPlanResetsAllActiveMatchesAndAdvancesTime(t *testing.T) {
	truncateTables(t)

	now := GetDBTimestamp()
	plan := &SubscriptionPlan{
		Id:               9101,
		Title:            "Pro",
		PriceAmount:      10,
		DurationUnit:     SubscriptionDurationMonth,
		DurationValue:    1,
		TotalAmount:      1000,
		QuotaResetPeriod: SubscriptionResetDaily,
	}
	otherPlan := &SubscriptionPlan{
		Id:               9102,
		Title:            "Basic",
		PriceAmount:      1,
		DurationUnit:     SubscriptionDurationMonth,
		DurationValue:    1,
		TotalAmount:      100,
		QuotaResetPeriod: SubscriptionResetDaily,
	}
	seedSubscriptionResetPlan(t, plan)
	seedSubscriptionResetPlan(t, otherPlan)

	activeEnd := now + 30*24*3600
	expiredEnd := now - 1
	seedSubscriptionResetSub(t, &UserSubscription{Id: 9201, UserId: 101, PlanId: plan.Id, AmountTotal: 1000, AmountUsed: 300, StartTime: now - 3600, EndTime: activeEnd, Status: "active", LastResetTime: now - 3600, NextResetTime: now + 120})
	seedSubscriptionResetSub(t, &UserSubscription{Id: 9202, UserId: 101, PlanId: plan.Id, AmountTotal: 1000, AmountUsed: 500, StartTime: now - 3600, EndTime: activeEnd, Status: "active", LastResetTime: now - 3600, NextResetTime: now + 120})
	seedSubscriptionResetSub(t, &UserSubscription{Id: 9203, UserId: 101, PlanId: otherPlan.Id, AmountTotal: 100, AmountUsed: 60, StartTime: now - 3600, EndTime: activeEnd, Status: "active", LastResetTime: now - 3600, NextResetTime: now + 120})
	seedSubscriptionResetSub(t, &UserSubscription{Id: 9204, UserId: 101, PlanId: plan.Id, AmountTotal: 1000, AmountUsed: 700, StartTime: now - 7200, EndTime: expiredEnd, Status: "active", LastResetTime: now - 3600, NextResetTime: now - 10})
	seedSubscriptionResetSub(t, &UserSubscription{Id: 9205, UserId: 102, PlanId: plan.Id, AmountTotal: 1000, AmountUsed: 800, StartTime: now - 3600, EndTime: activeEnd, Status: "active", LastResetTime: now - 3600, NextResetTime: now + 120})
	seedSubscriptionResetSub(t, &UserSubscription{Id: 9206, UserId: 101, PlanId: plan.Id, AmountTotal: 1000, AmountUsed: 900, StartTime: now - 3600, EndTime: activeEnd, Status: "cancelled", LastResetTime: now - 3600, NextResetTime: now + 120})

	beforeReset := GetDBTimestamp()
	result, err := AdminResetUserSubscriptionsByPlan(101, plan.Id, true)
	afterReset := GetDBTimestamp()

	require.NoError(t, err)
	require.NotNil(t, result)
	assert.Equal(t, plan.Id, result.PlanId)
	assert.Equal(t, 2, result.MatchedCount)
	assert.Equal(t, 2, result.ResetCount)
	assert.Equal(t, 1, result.UserCount)
	assert.Equal(t, []int{101}, result.AffectedUserIds)
	assert.True(t, result.AdvanceResetTime)

	for _, id := range []int{9201, 9202} {
		sub := getSubscriptionResetSub(t, id)
		assert.Zero(t, sub.AmountUsed)
		assert.GreaterOrEqual(t, sub.LastResetTime, beforeReset)
		assert.LessOrEqual(t, sub.LastResetTime, afterReset)
		assert.Equal(t, calcNextResetTime(time.Unix(sub.LastResetTime, 0), plan, sub.StartTime, sub.EndTime), sub.NextResetTime)
	}
	assert.EqualValues(t, 60, getSubscriptionResetSub(t, 9203).AmountUsed)
	assert.EqualValues(t, 700, getSubscriptionResetSub(t, 9204).AmountUsed)
	assert.EqualValues(t, 800, getSubscriptionResetSub(t, 9205).AmountUsed)
	assert.EqualValues(t, 900, getSubscriptionResetSub(t, 9206).AmountUsed)
}

func TestAdminResetUserSubscriptionsByPlanKeepsResetTimes(t *testing.T) {
	truncateTables(t)

	now := GetDBTimestamp()
	plan := &SubscriptionPlan{
		Id:               9301,
		Title:            "Team",
		PriceAmount:      20,
		DurationUnit:     SubscriptionDurationMonth,
		DurationValue:    1,
		TotalAmount:      2000,
		QuotaResetPeriod: SubscriptionResetMonthly,
	}
	seedSubscriptionResetPlan(t, plan)

	lastReset := now - 86400
	nextReset := now + 86400
	seedSubscriptionResetSub(t, &UserSubscription{Id: 9302, UserId: 201, PlanId: plan.Id, AmountTotal: 2000, AmountUsed: 1200, StartTime: now - 172800, EndTime: now + 30*24*3600, Status: "active", LastResetTime: lastReset, NextResetTime: nextReset})

	result, err := AdminResetUserSubscriptionsByPlan(201, plan.Id, false)

	require.NoError(t, err)
	assert.False(t, result.AdvanceResetTime)
	sub := getSubscriptionResetSub(t, 9302)
	assert.Zero(t, sub.AmountUsed)
	assert.Equal(t, lastReset, sub.LastResetTime)
	assert.Equal(t, nextReset, sub.NextResetTime)
}

func TestAdminResetUserSubscriptionsByPlanNoActiveMatchReturnsError(t *testing.T) {
	truncateTables(t)

	now := GetDBTimestamp()
	plan := &SubscriptionPlan{
		Id:            9401,
		Title:         "Expired",
		PriceAmount:   10,
		DurationUnit:  SubscriptionDurationMonth,
		DurationValue: 1,
		TotalAmount:   1000,
	}
	seedSubscriptionResetPlan(t, plan)
	seedSubscriptionResetSub(t, &UserSubscription{Id: 9402, UserId: 301, PlanId: plan.Id, AmountTotal: 1000, AmountUsed: 500, StartTime: now - 7200, EndTime: now - 1, Status: "active"})

	result, err := AdminResetUserSubscriptionsByPlan(301, plan.Id, true)

	require.Error(t, err)
	assert.Nil(t, result)
	assert.True(t, strings.Contains(err.Error(), "This user has no active subscription to this plan"))
}

func TestAdminResetPlanSubscriptionsResetsAllActiveUsers(t *testing.T) {
	truncateTables(t)

	now := GetDBTimestamp()
	plan := &SubscriptionPlan{
		Id:               9501,
		Title:            "Business",
		PriceAmount:      30,
		DurationUnit:     SubscriptionDurationMonth,
		DurationValue:    1,
		TotalAmount:      3000,
		QuotaResetPeriod: SubscriptionResetNever,
	}
	seedSubscriptionResetPlan(t, plan)

	activeEnd := now + 30*24*3600
	seedSubscriptionResetSub(t, &UserSubscription{Id: 9502, UserId: 401, PlanId: plan.Id, AmountTotal: 3000, AmountUsed: 1000, StartTime: now - 3600, EndTime: activeEnd, Status: "active", LastResetTime: now - 3600, NextResetTime: now + 10})
	seedSubscriptionResetSub(t, &UserSubscription{Id: 9503, UserId: 401, PlanId: plan.Id, AmountTotal: 3000, AmountUsed: 1100, StartTime: now - 3500, EndTime: activeEnd, Status: "active", LastResetTime: now - 3600, NextResetTime: now + 10})
	seedSubscriptionResetSub(t, &UserSubscription{Id: 9504, UserId: 402, PlanId: plan.Id, AmountTotal: 3000, AmountUsed: 1200, StartTime: now - 3400, EndTime: activeEnd, Status: "active", LastResetTime: now - 3600, NextResetTime: now + 10})
	seedSubscriptionResetSub(t, &UserSubscription{Id: 9505, UserId: 403, PlanId: plan.Id, AmountTotal: 3000, AmountUsed: 1300, StartTime: now - 7200, EndTime: now - 1, Status: "active", LastResetTime: now - 3600, NextResetTime: now - 10})
	seedSubscriptionResetSub(t, &UserSubscription{Id: 9506, UserId: 404, PlanId: plan.Id, AmountTotal: 3000, AmountUsed: 1400, StartTime: now - 3600, EndTime: activeEnd, Status: "cancelled", LastResetTime: now - 3600, NextResetTime: now + 10})

	result, err := AdminResetPlanSubscriptions(plan.Id, true)

	require.NoError(t, err)
	require.NotNil(t, result)
	assert.Equal(t, 3, result.MatchedCount)
	assert.Equal(t, 3, result.ResetCount)
	assert.Equal(t, 2, result.UserCount)
	assert.Equal(t, []int{401, 402}, result.AffectedUserIds)
	for _, id := range []int{9502, 9503, 9504} {
		sub := getSubscriptionResetSub(t, id)
		assert.Zero(t, sub.AmountUsed)
		assert.Zero(t, sub.LastResetTime)
		assert.Zero(t, sub.NextResetTime)
	}
	assert.EqualValues(t, 1300, getSubscriptionResetSub(t, 9505).AmountUsed)
	assert.EqualValues(t, 1400, getSubscriptionResetSub(t, 9506).AmountUsed)
}

func TestAdminResetPlanSubscriptionsNoMatchSucceeds(t *testing.T) {
	truncateTables(t)

	plan := &SubscriptionPlan{
		Id:            9601,
		Title:         "Empty",
		PriceAmount:   10,
		DurationUnit:  SubscriptionDurationMonth,
		DurationValue: 1,
		TotalAmount:   1000,
	}
	seedSubscriptionResetPlan(t, plan)

	result, err := AdminResetPlanSubscriptions(plan.Id, true)

	require.NoError(t, err)
	require.NotNil(t, result)
	assert.Zero(t, result.MatchedCount)
	assert.Zero(t, result.ResetCount)
	assert.Zero(t, result.UserCount)
	assert.Empty(t, result.AffectedUserIds)
}

func TestBillingMonthResetKeepsPurchaseDay(t *testing.T) {
	start := time.Date(2028, time.January, 31, 12, 10, 0, 0, time.UTC)
	plan := &SubscriptionPlan{DurationUnit: SubscriptionDurationMonth, DurationValue: 1, QuotaResetPeriod: SubscriptionResetBillingMonth}
	end, err := calcPlanEndTime(start, plan)
	require.NoError(t, err)
	february := time.Date(2028, time.February, 29, 12, 10, 0, 0, time.UTC)
	assert.Equal(t, february.Unix(), end)
	assert.Zero(t, calcNextResetTime(start, plan, start.Unix(), end))
	plan.DurationValue = 3
	end, err = calcPlanEndTime(start, plan)
	require.NoError(t, err)
	assert.Equal(t, february.Unix(), calcNextResetTime(start, plan, start.Unix(), end))
	march := time.Date(2028, time.March, 31, 12, 10, 0, 0, time.UTC)
	assert.Equal(t, march.Unix(), calcNextResetTime(february, plan, start.Unix(), end))
	assert.Zero(t, calcNextResetTime(march, plan, start.Unix(), end))
	plan.QuotaResetPeriod = SubscriptionResetMonthly
	assert.Equal(t, time.Date(2028, time.February, 1, 0, 0, 0, 0, time.UTC).Unix(), calcNextResetTime(start, plan, start.Unix(), end))
}

func TestSubscriptionSettlementDatabaseMatrix(t *testing.T) {
	previous, unit := operation_setting.USDExchangeRate, common.QuotaPerUnit
	t.Cleanup(func() { operation_setting.USDExchangeRate, common.QuotaPerUnit = previous, unit })
	common.QuotaPerUnit = 500000
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			usePromotionDB(t, dialect)
			pool, err := DB.DB()
			require.NoError(t, err)
			if dialect != "sqlite" {
				pool.SetMaxOpenConns(4)
			}
			for _, v := range []any{&SubscriptionOrder{}, &SubscriptionPlan{}, &UserSubscription{}, &SubscriptionPreConsumeRecord{}} {
				require.NoError(t, DB.AutoMigrate(v))
				t.Cleanup(func() { assert.NoError(t, DB.Migrator().DropTable(v)) })
			}
			operation_setting.USDExchangeRate = 7
			buyer := User{Username: "plan-owner", Group: "default", Quota: 20000000}
			require.NoError(t, DB.Create(&buyer).Error)
			plan := SubscriptionPlan{Title: "Plan", Currency: "USD", PriceAmount: 10, ActivationMode: SubscriptionChoice, TotalAmount: 100, Enabled: true, DurationUnit: "day", DurationValue: 2, CreemProductId: "product", QuotaResetPeriod: "daily"}
			require.NoError(t, DB.Create(&plan).Error)
			q, err := QuoteSubscription(buyer.Id, plan, PaymentProviderCreem, PaymentMethodCreem, "shop", "CNY", "immediate")
			require.NoError(t, err)
			require.EqualValues(t, 7000, q.Minor)
			require.NoError(t, q.CreateOrder("one"))
			require.NoError(t, q.CreateOrder("two"))
			op := SubscriptionReceipt{Provider: q.Provider, Method: q.Method, Product: q.Product, Merchant: q.Merchant, Transaction: "transaction", Currency: "CNY", Minor: 7000, Paid: true}
			for _, change := range []func(*SubscriptionReceipt){
				func(r *SubscriptionReceipt) { r.Minor-- },
				func(r *SubscriptionReceipt) { r.Currency = "USD" },
				func(r *SubscriptionReceipt) { r.Product = "other" },
				func(r *SubscriptionReceipt) { r.Merchant = "other" },
				func(r *SubscriptionReceipt) { r.Transaction = "" },
				func(r *SubscriptionReceipt) { r.Method = "stripe" },
				func(r *SubscriptionReceipt) { r.Paid = false },
			} {
				bad := op
				change(&bad)
				require.ErrorIs(t, CompleteSubscriptionOrder("one", bad), ErrSubscriptionPaymentMismatch)
			}
			require.NoError(t, DB.Model(&SubscriptionOrder{}).Where("trade_no = ?", "one").Update("plan_id", plan.Id+1).Error)
			require.ErrorIs(t, CompleteSubscriptionOrder("one", op), ErrSubscriptionPaymentMismatch)
			require.NoError(t, DB.Model(&SubscriptionOrder{}).Where("trade_no = ?", "one").Update("plan_id", plan.Id).Error)
			count, err := CountUserSubscriptionsByPlan(buyer.Id, plan.Id)
			require.NoError(t, err)
			assert.Zero(t, count)

			operation_setting.USDExchangeRate = 8
			require.Error(t, q.CreateOrder("stale-rate"))
			operation_setting.USDExchangeRate = 7
			require.NoError(t, DB.Model(&plan).Updates(map[string]any{"total_amount": 10000, "price_amount": 259, "currency": "CNY", "upgrade_group": "vip", "quota_reset_period": "never"}).Error)
			require.Error(t, q.CreateOrder("stale-plan"))
			results := make(chan error, 2)
			for range 2 {
				go func() { results <- CompleteSubscriptionOrder("one", op) }()
			}
			for range 2 {
				require.NoError(t, <-results)
			}
			require.Error(t, CompleteSubscriptionOrder("two", op))
			var active UserSubscription
			require.NoError(t, DB.First(&active).Error)
			assert.EqualValues(t, 100, active.AmountTotal)
			assert.Equal(t, "daily", active.ResetPeriod)
			assert.Empty(t, active.UpgradeGroup)
			count, err = CountUserSubscriptionsByPlan(buyer.Id, plan.Id)
			require.NoError(t, err)
			assert.EqualValues(t, 1, count)

			require.NoError(t, DB.First(&plan, plan.Id).Error)
			t.Run("wallet reservations", func(t *testing.T) {
				resetBatchUpdateTestState(t)
				useUserCacheMiniRedis(t)
				common.BatchUpdateEnabled = true
				payer := createReserveTestUser(t, 20000000)
				balance, err := QuoteSubscription(payer.Id, plan, PaymentProviderBalance, PaymentMethodBalance, "wallet", "USD", "immediate")
				require.NoError(t, err)
				require.Equal(t, 18500000, balance.WalletQuota)
				reserved, err := TryReserveUserQuota(payer.Id, 2000000)
				require.NoError(t, err)
				require.True(t, reserved)
				require.ErrorContains(t, balance.PurchaseWithBalance(), "Insufficient balance")
				require.Equal(t, 20000000, getUserQuotaFromDB(t, payer.Id))
				require.NoError(t, batchUpdate())
				require.Equal(t, 18000000, getUserQuotaFromDB(t, payer.Id))

				// A reservation on another gateway is visible only in Redis.
				second := createReserveTestUser(t, 20000000)
				balance, err = QuoteSubscription(second.Id, plan, PaymentProviderBalance, PaymentMethodBalance, "wallet", "USD", "immediate")
				require.NoError(t, err)
				require.NoError(t, populateUserCache(second))
				status, _, err := cacheTryReserveUserQuota(second.Id, 2000000)
				require.NoError(t, err)
				require.Equal(t, cacheQuotaOK, status)
				require.ErrorContains(t, balance.PurchaseWithBalance(), "Insufficient balance")
				assert.Equal(t, 20000000, getUserQuotaFromDB(t, second.Id))
				count, err := CountUserSubscriptionsByPlan(second.Id, plan.Id)
				require.NoError(t, err)
				assert.Zero(t, count)
				require.NoError(t, cacheIncrUserQuota(second.Id, 1000000))
				for range 2 {
					require.NoError(t, balance.PurchaseWithBalance())
				}
				cached, err := cacheGetUserBase(second.Id)
				require.NoError(t, err)
				assert.Equal(t, 500000, cached.Quota)
				assert.Equal(t, 1500000, getUserQuotaFromDB(t, second.Id))

				// A missing counter is populated from the locked row. A rejected
				// grant must undo both the SQL and live wallet debits.
				single := SubscriptionPlan{Title: "One", Enabled: true, Currency: "USD", PriceAmount: 1, DurationUnit: "day", DurationValue: 1, MaxPurchasePerUser: 1}
				require.NoError(t, DB.Create(&single).Error)
				third := createReserveTestUser(t, 2000000)
				for i := range 2 {
					one, err := QuoteSubscription(third.Id, single, PaymentProviderBalance, PaymentMethodBalance, "wallet", "USD", "immediate")
					require.NoError(t, err)
					err = one.PurchaseWithBalance()
					if i == 0 {
						require.NoError(t, err)
					} else {
						require.ErrorContains(t, err, "Purchase limit")
					}
				}
				cached, err = cacheGetUserBase(third.Id)
				require.NoError(t, err)
				assert.Equal(t, 1500000, cached.Quota)
				assert.Equal(t, 1500000, getUserQuotaFromDB(t, third.Id))
			})
			yuan, err := QuoteSubscription(buyer.Id, plan, PaymentProviderCreem, PaymentMethodCreem, "shop", "CNY", "extend")
			require.NoError(t, err)
			assert.EqualValues(t, 25900, yuan.Minor)
			wallet, err := QuoteSubscription(buyer.Id, plan, PaymentProviderBalance, PaymentMethodBalance, "wallet", "USD", "extend")
			require.NoError(t, err)
			assert.EqualValues(t, 3700, wallet.Minor)
			assert.Equal(t, 18500000, wallet.WalletQuota)
			for range 2 {
				go func() { results <- wallet.PurchaseWithBalance() }()
			}
			for range 2 {
				require.NoError(t, <-results)
			}
			count, err = CountUserSubscriptionsByPlan(buyer.Id, plan.Id)
			require.NoError(t, err)
			require.EqualValues(t, 2, count)
			require.NoError(t, DB.First(&buyer, buyer.Id).Error)
			assert.Equal(t, "default", buyer.Group)
			assert.Equal(t, 1500000, buyer.Quota)
			var future UserSubscription
			require.NoError(t, DB.Where("status = ?", "scheduled").First(&future).Error)
			assert.Equal(t, active.EndTime, future.StartTime)
			assert.EqualValues(t, 2*86400, future.EndTime-future.StartTime)
			_, err = PreConsumeUserSubscription("before", buyer.Id, "chat", 0, 101)
			require.ErrorContains(t, err, "insufficient")
			now := GetDBTimestamp()
			require.NoError(t, DB.Model(&active).Update("end_time", now).Error)
			require.NoError(t, DB.Model(&future).Update("start_time", now).Error)
			n, err := ExpireDueSubscriptions(10)
			require.NoError(t, err)
			assert.Equal(t, 1, n)
			n, err = ActivateDueSubscriptions(10)
			require.NoError(t, err)
			assert.Equal(t, 1, n)
			n, err = ActivateDueSubscriptions(10)
			require.NoError(t, err)
			assert.Zero(t, n)
			require.NoError(t, DB.First(&buyer, buyer.Id).Error)
			assert.Equal(t, "vip", buyer.Group)
			use, err := PreConsumeUserSubscription("after", buyer.Id, "chat", 0, 101)
			require.NoError(t, err)
			assert.Equal(t, future.Id, use.UserSubscriptionId)
			assert.Equal(t, plan.Id, use.PlanId)

			require.NoError(t, DB.Model(&plan).Update("max_purchase_per_user", 3).Error)
			require.NoError(t, DB.First(&plan, plan.Id).Error)
			next, err := QuoteSubscription(buyer.Id, plan, PaymentProviderCreem, PaymentMethodCreem, "shop", "CNY", "immediate")
			require.NoError(t, err)
			for _, trade := range []string{"three", "four"} {
				require.NoError(t, next.CreateOrder(trade))
			}
			for _, trade := range []string{"three", "four"} {
				go func() {
					receipt := op
					receipt.Transaction = trade
					receipt.Minor = next.Minor
					results <- CompleteSubscriptionOrder(trade, receipt)
				}()
			}
			first, second := <-results, <-results
			require.NotEqual(t, first == nil, second == nil, "only one remaining grant: %v %v", first, second)
			count, err = CountUserSubscriptionsByPlan(buyer.Id, plan.Id)
			require.NoError(t, err)
			assert.EqualValues(t, 3, count)
			activeSubs, err := GetAllActiveUserSubscriptions(buyer.Id)
			require.NoError(t, err)
			assert.Len(t, activeSubs, 2)
		})
	}
}
