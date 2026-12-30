package model

import (
	"errors"
	"sync"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/bytedance/gopkg/util/gopool"
	"gorm.io/gorm"
)

type UserGroupPromotionStatus struct {
	CurrentGroup string `json:"current_group"`
	Promoted     bool   `json:"promoted"`
	Metrics      struct {
		UsedQuotaUSD float64 `json:"used_quota_usd"`
		TopupAmount  float64 `json:"topup_amount"`
		RequestCount int     `json:"request_count"`
		AffCount     int     `json:"aff_count"`
	} `json:"metrics"`
	Tiers []ratio_setting.AutoPromoteTierStatus `json:"tiers"`
}

// Only in-flight checks have an entry. Reserve the user before queueing async work.
var userPromotions sync.Map // user ID -> completion channel

func lockUserPromotion(userId int, wait bool) (unlock func()) {
	done := make(chan struct{})
	for {
		current, loaded := userPromotions.LoadOrStore(userId, done)
		if !loaded {
			return func() {
				userPromotions.Delete(userId)
				close(done)
			}
		}
		if !wait {
			return nil
		}
		<-current.(chan struct{})
	}
}

func TriggerAutoPromoteUserGroupAsync(userId int) {
	if userId <= 0 || !ratio_setting.HasActiveAutoPromoteRules() {
		return
	}
	unlock := lockUserPromotion(userId, false)
	if unlock == nil {
		return
	}
	gopool.Go(func() {
		defer unlock()
		if _, _, _, err := checkUserPromotion(userId); err != nil {
			common.SysError(common.LogText("failed to check group promotion for user %d: %v", userId, err))
		}
	})
}

func CheckAndPromoteUserGroup(userId int) (promoted bool, fromGroup string, toGroup string, err error) {
	if userId <= 0 || !ratio_setting.HasActiveAutoPromoteRules() {
		return false, "", "", nil
	}
	unlock := lockUserPromotion(userId, true)
	defer unlock()
	return checkUserPromotion(userId)
}

func promotionUsers() *gorm.DB {
	return DB.Model(&User{}).Select("id, " + commonGroupCol + ", used_quota, request_count, aff_count, status")
}

// Promotion tracks purchased units before group discounts, including
// purchases that cannot be represented by the legacy integer amount.
const purchasedUnitsTotal = "COALESCE(SUM(COALESCE(fractional_units, amount)), 0)"

func successfulTopupAmount(userId int) (float64, error) {
	var amount float64
	err := DB.Model(&TopUp{}).Select(purchasedUnitsTotal).
		Where("user_id = ? AND status = ?", userId, common.TopUpStatusSuccess).
		Scan(&amount).Error
	return amount, err
}

func (user *User) promotionMetrics(topupAmount float64) ratio_setting.UserPromotionMetrics {
	return ratio_setting.UserPromotionMetrics{
		CurrentGroup: user.Group,
		UsedQuota:    int64(user.UsedQuota),
		QuotaPerUnit: common.QuotaPerUnit,
		TopupAmount:  topupAmount,
		RequestCount: user.RequestCount,
		AffCount:     user.AffCount,
	}.Normalized()
}

func checkUserPromotion(userId int) (bool, string, string, error) {
	var user User
	err := promotionUsers().Where("id = ?", userId).Take(&user).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return false, "", "", nil
	}
	if err != nil || user.Status != common.UserStatusEnabled {
		return false, "", "", err
	}
	var amount float64
	if ratio_setting.NeedsTopupAmountForAutoPromote() {
		amount, err = successfulTopupAmount(userId)
		if err != nil {
			return false, "", "", err
		}
	}
	return applyUserPromotion(&user, amount, ratio_setting.GetUserGroupsCopy())
}

// The conditional update also protects against concurrent changes on other nodes
// and manual or subscription changes made after reading a batch.
func applyUserPromotion(user *User, amount float64, groups map[string]ratio_setting.UserGroupConfig) (bool, string, string, error) {
	metrics := user.promotionMetrics(amount)
	target, ok := ratio_setting.EvaluateAutoPromotion(groups, metrics)
	if !ok {
		return false, "", "", nil
	}
	res := DB.Model(&User{}).
		Where("id = ? AND "+commonGroupCol+" = ? AND status = ?", user.Id, user.Group, common.UserStatusEnabled).
		Update(commonGroupCol, target)
	if res.Error != nil || res.RowsAffected != 1 {
		return false, "", "", res.Error
	}
	if err := RefreshUserGroupCache(user.Id); err != nil {
		common.SysError(common.LogText("failed to refresh user group cache after promotion for user %d: %v", user.Id, err))
	}
	RecordLog(user.Id, LogTypeSystem, common.NewMessage("User group auto-promoted from {{from}} to {{to}}", map[string]any{
		"from": metrics.CurrentGroup, "to": target,
	}))
	common.SysLog(common.LogText("user %d group auto-promoted from %s to %s", user.Id, metrics.CurrentGroup, target))
	return true, metrics.CurrentGroup, target, nil
}

func EvaluateAllUsersAutoPromotion() (checked int, promoted int, err error) {
	if !ratio_setting.HasActiveAutoPromoteRules() {
		return 0, 0, nil
	}
	var users []User
	err = promotionUsers().Where("status = ?", common.UserStatusEnabled).
		FindInBatches(&users, 200, func(_ *gorm.DB, _ int) error {
			groups := ratio_setting.GetUserGroupsCopy()
			var amounts map[int]float64
			if ratio_setting.NeedsTopupAmountForAutoPromote() {
				ids := make([]int, len(users))
				for i := range users {
					ids[i] = users[i].Id
				}
				var totals []struct {
					UserId int
					Total  float64
				}
				if err := DB.Model(&TopUp{}).Select("user_id, "+purchasedUnitsTotal+" AS total").
					Where("user_id IN ? AND status = ?", ids, common.TopUpStatusSuccess).
					Group("user_id").Scan(&totals).Error; err != nil {
					return err
				}
				amounts = make(map[int]float64, len(totals))
				for _, row := range totals {
					amounts[row.UserId] = row.Total
				}
			}
			for i := range users {
				user := &users[i]
				unlock := lockUserPromotion(user.Id, true)
				changed, _, _, err := applyUserPromotion(user, amounts[user.Id], groups)
				unlock()
				if err != nil {
					return err
				}
				checked++
				if changed {
					promoted++
				}
			}
			return nil
		}).Error
	return checked, promoted, err
}

func GetUserGroupPromotionStatus(userId int) (*UserGroupPromotionStatus, error) {
	promoted, _, _, err := CheckAndPromoteUserGroup(userId)
	if err != nil {
		common.SysError(common.LogText("failed to check group promotion for user %d: %v", userId, err))
	}
	var user User
	if err := promotionUsers().Where("id = ?", userId).Take(&user).Error; err != nil {
		return nil, err
	}
	// The profile displays actual lifetime totals even when no rule requires a top-up.
	amount, err := successfulTopupAmount(userId)
	if err != nil {
		common.SysError(common.LogText("failed to load top-up total for user %d: %v", userId, err))
	}
	metrics := user.promotionMetrics(amount)
	status := &UserGroupPromotionStatus{
		CurrentGroup: metrics.CurrentGroup,
		Promoted:     promoted,
		Tiers:        ratio_setting.EvaluateAutoPromotionTiers(ratio_setting.GetUserGroupsCopy(), metrics),
	}
	status.Metrics.UsedQuotaUSD = float64(metrics.UsedQuota) / metrics.QuotaPerUnit
	status.Metrics.TopupAmount = metrics.TopupAmount
	status.Metrics.RequestCount = metrics.RequestCount
	status.Metrics.AffCount = metrics.AffCount
	return status, nil
}
