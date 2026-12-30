package model

import (
	"math"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/shopspring/decimal"
)

type UserAccountStats struct {
	UsedQuota    int64
	RequestCount int
	AffCount     int
}

// GetUserGroupAccessMetrics collects only the metrics required by the rules
// being evaluated. Pure balance rules read exclusively from the user cache and
// issue zero extra database queries.
func GetUserGroupAccessMetrics(
	userId int,
	knownQuota *int,
	knownRole *int,
	needsStats bool,
	needsTopup bool,
) (ratio_setting.GroupAccessMetrics, error) {
	metrics := ratio_setting.GroupAccessMetrics{
		QuotaPerUnit: common.QuotaPerUnit,
	}
	if userId <= 0 {
		return metrics.Normalized(), nil
	}

	if knownQuota != nil && knownRole != nil {
		metrics.BalanceQuota = int64(*knownQuota)
		metrics.UserRole = *knownRole
	} else {
		userCache, err := GetUserCache(userId)
		if err != nil {
			return metrics.Normalized(), err
		}
		metrics.BalanceQuota = int64(userCache.Quota)
		metrics.UserRole = userCache.Role
	}

	if needsStats {
		var stats UserAccountStats
		err := DB.Model(&User{}).
			Select("used_quota, request_count, aff_count").
			Where("id = ?", userId).
			Take(&stats).Error
		if err != nil {
			return metrics.Normalized(), err
		}
		metrics.UsedQuota = stats.UsedQuota
		metrics.RequestCount = stats.RequestCount
		metrics.AffCount = stats.AffCount
	}

	if needsTopup {
		// A fractional purchase has a credit snapshot but no whole units.
		// Subscription receipts have neither and do not fund the wallet.
		rows, err := DB.Model(&TopUp{}).Select("payment_provider, amount, money, credit_quota").
			Where("user_id = ? AND status = ? AND (amount > 0 OR credit_quota IS NOT NULL)", userId, common.TopUpStatusSuccess).Rows()
		if err != nil {
			return metrics.Normalized(), err
		}
		defer rows.Close()
		unit := decimal.NewFromFloat(metrics.Normalized().QuotaPerUnit)
		total := decimal.Zero
		for rows.Next() {
			var order TopUp
			if err := DB.ScanRows(rows, &order); err != nil {
				return metrics.Normalized(), err
			}
			if order.CreditQuota != nil {
				quota, err := order.creditedQuota()
				if err != nil {
					return metrics.Normalized(), err
				}
				total = total.Add(decimal.NewFromInt(int64(quota)))
				continue
			}
			credit := decimal.NewFromInt(order.Amount)
			switch order.PaymentProvider {
			case PaymentProviderStripe:
				if math.IsNaN(order.Money) || math.IsInf(order.Money, 0) || order.Money < 0 {
					return metrics.Normalized(), ErrInvalidTopUpQuota
				}
				credit = decimal.NewFromFloat(order.Money).Mul(unit)
			case PaymentProviderCreem:
				// Already denominated in quota.
			default:
				credit = credit.Mul(unit)
			}
			total = total.Add(credit.Round(0))
		}
		if err := rows.Err(); err != nil {
			return metrics.Normalized(), err
		}
		metrics.TopupQuota = &total
		amount := total.Rat()
		metrics.TopupAmount, _ = amount.Quo(amount, unit.Rat()).Float64()
	}

	return metrics.Normalized(), nil
}
