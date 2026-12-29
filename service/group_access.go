package service

import (
	"math"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
)

func extractContextUserQuotaRole(c *gin.Context) (userId int, quotaPtr *int, rolePtr *int) {
	if c == nil {
		return 0, nil, nil
	}
	userId = c.GetInt("id")
	if userId <= 0 {
		return 0, nil, nil
	}
	if rawQuota, ok := common.GetContextKey(c, constant.ContextKeyUserQuota); ok {
		if q, ok := rawQuota.(int); ok {
			quotaPtr = &q
		}
	}
	if rawRole, ok := common.GetContextKey(c, constant.ContextKeyUserRole); ok {
		if r, ok := rawRole.(int); ok {
			rolePtr = &r
		}
	}
	if rolePtr == nil {
		if rawRole, ok := c.Get("role"); ok {
			if r, ok := rawRole.(int); ok {
				rolePtr = &r
			}
		}
	}
	return userId, quotaPtr, rolePtr
}

// EvaluatePricingGroupAccess evaluates the access rule for a single pricing
// group. When no enabled rule exists on that group, it returns Allowed=true
// without touching the cache or database.
func EvaluatePricingGroupAccess(
	userId int,
	knownQuota *int,
	knownRole *int,
	group string,
) (ratio_setting.GroupAccessEvalResult, error) {
	if !ratio_setting.HasActiveGroupAccessRules() {
		return ratio_setting.GroupAccessEvalResult{Allowed: true}, nil
	}
	rule, ok := ratio_setting.GetGroupAccessRule(group)
	if !ok || !rule.Enabled {
		return ratio_setting.GroupAccessEvalResult{Allowed: true}, nil
	}
	if userId <= 0 {
		return ratio_setting.EvaluateGroupAccess(rule, true, ratio_setting.GroupAccessMetrics{
			QuotaPerUnit: common.QuotaPerUnit,
		}), nil
	}
	if knownRole != nil && rule.ExemptAdmin && *knownRole >= common.RoleAdminUser {
		ruleCopy := rule
		return ratio_setting.GroupAccessEvalResult{
			Allowed: true,
			Exempt:  true,
			Rule:    &ruleCopy,
		}, nil
	}

	metrics, err := model.GetUserGroupAccessMetrics(
		userId,
		knownQuota,
		knownRole,
		rule.NeedsAccountStats(),
		rule.NeedsTopupAmount(),
	)
	if err != nil {
		return ratio_setting.GroupAccessEvalResult{}, err
	}
	return ratio_setting.EvaluateGroupAccess(rule, true, metrics), nil
}

// EvaluatePricingGroupAccessFromContext evaluates a single pricing group using
// the user information already populated on the Gin context.
func EvaluatePricingGroupAccessFromContext(
	c *gin.Context,
	group string,
) (ratio_setting.GroupAccessEvalResult, error) {
	userId, quotaPtr, rolePtr := extractContextUserQuotaRole(c)
	return EvaluatePricingGroupAccess(userId, quotaPtr, rolePtr, group)
}

// EvaluatePricingGroupsAccess evaluates access rules for a set of pricing
// groups in one pass, querying user metrics at most once.
func EvaluatePricingGroupsAccess(
	userId int,
	knownQuota *int,
	knownRole *int,
	groups []string,
) (map[string]ratio_setting.GroupAccessEvalResult, error) {
	if !ratio_setting.HasActiveGroupAccessRules() || len(groups) == 0 {
		return nil, nil
	}
	allRules := ratio_setting.GetGroupAccessRulesCopy()
	if len(allRules) == 0 {
		return nil, nil
	}

	relevant := make(map[string]ratio_setting.GroupAccessRule)
	var needsStats, needsTopup, needsMetrics bool
	for _, g := range groups {
		rule, ok := allRules[strings.TrimSpace(g)]
		if !ok || !rule.Enabled {
			continue
		}
		relevant[g] = rule
		if knownRole != nil && rule.ExemptAdmin && *knownRole >= common.RoleAdminUser {
			continue
		}
		needsMetrics = true
		needsStats = needsStats || rule.NeedsAccountStats()
		needsTopup = needsTopup || rule.NeedsTopupAmount()
	}
	if len(relevant) == 0 {
		return nil, nil
	}

	var metrics ratio_setting.GroupAccessMetrics
	if needsMetrics && userId > 0 {
		var err error
		metrics, err = model.GetUserGroupAccessMetrics(userId, knownQuota, knownRole, needsStats, needsTopup)
		if err != nil {
			return nil, err
		}
	} else {
		metrics = ratio_setting.GroupAccessMetrics{QuotaPerUnit: common.QuotaPerUnit}.Normalized()
		if userId > 0 && knownRole != nil {
			metrics.UserRole = *knownRole
		}
	}

	results := make(map[string]ratio_setting.GroupAccessEvalResult, len(relevant))
	for group, rule := range relevant {
		results[group] = ratio_setting.EvaluateGroupAccess(rule, true, metrics)
	}
	return results, nil
}

// EvaluatePricingGroupsAccessFromContext evaluates multiple pricing groups for
// the authenticated (or anonymous) viewer attached to the Gin context.
func EvaluatePricingGroupsAccessFromContext(
	c *gin.Context,
	groups []string,
) (map[string]ratio_setting.GroupAccessEvalResult, error) {
	userId, quotaPtr, rolePtr := extractContextUserQuotaRole(c)
	return EvaluatePricingGroupsAccess(userId, quotaPtr, rolePtr, groups)
}

func formatAccessRuleUSD(usd float64, quota bool) string {
	if math.IsNaN(usd) || math.IsInf(usd, 0) {
		return "-"
	}
	amount := decimal.NewFromFloat(usd)
	if operation_setting.GetQuotaDisplayType() == operation_setting.QuotaDisplayTypeTokens {
		unit := ratio_setting.GroupAccessMetrics{QuotaPerUnit: common.QuotaPerUnit}.Normalized().QuotaPerUnit
		tokens := amount.Mul(decimal.NewFromFloat(unit))
		if quota {
			return tokens.Round(0).String()
		}
		return tokens.String()
	}
	rate := operation_setting.GetUsdToCurrencyRate(operation_setting.USDExchangeRate)
	if rate <= 0 || math.IsNaN(rate) || math.IsInf(rate, 0) {
		rate = 1
	}
	symbol := strings.TrimSpace(operation_setting.GetCurrencySymbol())
	if symbol == "" {
		symbol = "$"
		if operation_setting.GetQuotaDisplayType() == operation_setting.QuotaDisplayTypeCustom {
			symbol = "¤"
		}
	}
	return symbol + amount.Mul(decimal.NewFromFloat(rate)).String()
}

func formatGroupAccessConditionText(lang string, cond ratio_setting.GroupAccessCondition) string {
	var key string
	switch cond.Metric {
	case ratio_setting.GroupAccessMetricBalance:
		key = i18n.MsgGroupAccessCondBalanceGt
		if cond.Operator == ratio_setting.BalanceCompareGte {
			key = i18n.MsgGroupAccessCondBalanceGte
		}
	case ratio_setting.GroupAccessMetricUsedQuota:
		key = i18n.MsgGroupAccessCondUsedQuota
	case ratio_setting.GroupAccessMetricTopupAmount:
		key = i18n.MsgGroupAccessCondTopupAmount
	case ratio_setting.GroupAccessMetricRequestCount:
		key = i18n.MsgGroupAccessCondRequestCount
	case ratio_setting.GroupAccessMetricAffCount:
		key = i18n.MsgGroupAccessCondAffCount
	default:
		return ""
	}
	if cond.Metric == ratio_setting.GroupAccessMetricRequestCount || cond.Metric == ratio_setting.GroupAccessMetricAffCount {
		return i18n.Translate(lang, key, map[string]any{
			"Required": strconv.FormatFloat(cond.Required, 'f', 0, 64),
			"Current":  strconv.FormatFloat(cond.Current, 'f', 0, 64),
		})
	}
	return i18n.Translate(lang, key, map[string]any{
		"Required": formatAccessRuleUSD(cond.Required, false),
		"Current":  formatAccessRuleUSD(cond.Current, true),
	})
}

// FormatGroupAccessDeniedMessage builds a localized AI-client error message
// describing why access to a pricing group is currently locked.
func FormatGroupAccessDeniedMessage(c *gin.Context, group string, eval ratio_setting.GroupAccessEvalResult) string {
	isAny := eval.Rule != nil && eval.Rule.EffectiveMatchMode() == "any" && len(eval.UnmetConditions) > 1
	parts := make([]string, 0, len(eval.UnmetConditions))
	for _, cond := range eval.UnmetConditions {
		if text := formatGroupAccessConditionText(i18n.StatedLang(c), cond); text != "" {
			parts = append(parts, text)
		}
	}
	if len(parts) == 0 {
		return i18n.T(c, i18n.MsgAuthTokenGroupForbidden, map[string]any{"Group": group})
	}
	sepKey := i18n.MsgGroupAccessJoinAll
	msgKey := i18n.MsgAuthTokenGroupRuleUnmet
	if isAny {
		sepKey = i18n.MsgGroupAccessJoinAny
		msgKey = i18n.MsgAuthTokenGroupRuleUnmetAny
	}
	reason := strings.Join(parts, i18n.T(c, sepKey))
	return i18n.T(c, msgKey, map[string]any{
		"Group":  group,
		"Reason": reason,
	})
}

// FormatGroupAccessDeniedWebMessage builds a console API error message for
// endpoints translated by the frontend.
func FormatGroupAccessDeniedWebMessage(c *gin.Context, group string, eval ratio_setting.GroupAccessEvalResult) *common.Message {
	if len(eval.UnmetConditions) == 0 {
		return common.NewMessage("Group {{group}} is currently locked because access requirements are not met", map[string]any{
			"group": group,
		})
	}
	parts := make([]string, 0, len(eval.UnmetConditions))
	for _, cond := range eval.UnmetConditions {
		if text := formatGroupAccessConditionText("en", cond); text != "" {
			parts = append(parts, text)
		}
	}
	sepKey := i18n.MsgGroupAccessJoinAll
	if eval.Rule != nil && eval.Rule.EffectiveMatchMode() == "any" && len(parts) > 1 {
		sepKey = i18n.MsgGroupAccessJoinAny
	}
	return common.NewMessage("Group {{group}} is currently locked: {{reason}}", map[string]any{
		"group":         group,
		"reason":        strings.Join(parts, i18n.Translate("en", sepKey)),
		"access_status": eval,
	})
}
