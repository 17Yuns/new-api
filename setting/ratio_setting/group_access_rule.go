package ratio_setting

import (
	"errors"
	"fmt"
	"math"
	"strings"
	"sync"
	"sync/atomic"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/types"
	"github.com/shopspring/decimal"
	"github.com/tidwall/gjson"
)

const (
	GroupAccessRulesOptionKey = "group_ratio_setting.group_access_rules"

	BalanceCompareGt  = "gt"
	BalanceCompareGte = "gte"

	GroupAccessMetricBalance      = "balance"
	GroupAccessMetricUsedQuota    = "used_quota"
	GroupAccessMetricTopupAmount  = "topup_amount"
	GroupAccessMetricRequestCount = "request_count"
	GroupAccessMetricAffCount     = "aff_count"
)

// GroupAccessRule defines real-time eligibility conditions that dynamically
// enable or lock a pricing group for a user.
type GroupAccessRule struct {
	Enabled         bool    `json:"enabled"`
	MatchMode       string  `json:"match_mode,omitempty"`
	MinBalance      float64 `json:"min_balance,omitempty"`
	BalanceOperator string  `json:"balance_operator,omitempty"`
	MinUsedQuota    float64 `json:"min_used_quota,omitempty"`
	MinTopupAmount  float64 `json:"min_topup_amount,omitempty"`
	MinRequestCount int     `json:"min_request_count,omitempty"`
	MinAffCount     int     `json:"min_aff_count,omitempty"`
	ExemptAdmin     bool    `json:"exempt_admin"`
}

type GroupAccessMetrics struct {
	UserRole     int
	BalanceQuota int64
	UsedQuota    int64
	QuotaPerUnit float64
	TopupAmount  float64
	TopupQuota   *decimal.Decimal
	RequestCount int
	AffCount     int
}

type GroupAccessCondition struct {
	Metric   string  `json:"metric"`
	Operator string  `json:"operator"`
	Required float64 `json:"required"`
	Current  float64 `json:"current"`
}

type GroupAccessEvalResult struct {
	Allowed         bool                   `json:"allowed"`
	Exempt          bool                   `json:"exempt,omitempty"`
	Rule            *GroupAccessRule       `json:"rule,omitempty"`
	UnmetConditions []GroupAccessCondition `json:"unmet_conditions,omitempty"`
}

var (
	groupAccessRulesMap        = types.NewRWMap[string, GroupAccessRule]()
	groupAccessRulesUpdateMu   sync.Mutex
	activeGroupAccessRules     atomic.Bool
	groupAccessNeedsStats      atomic.Bool
	groupAccessNeedsTopupTotal atomic.Bool
)

func (r GroupAccessRule) HasThreshold() bool {
	return r.MinBalance > 0 || r.MinUsedQuota > 0 || r.MinTopupAmount > 0 || r.MinRequestCount > 0 || r.MinAffCount > 0
}

func (r GroupAccessRule) NeedsAccountStats() bool {
	return r.Enabled && (r.MinUsedQuota > 0 || r.MinRequestCount > 0 || r.MinAffCount > 0)
}

func (r GroupAccessRule) NeedsTopupAmount() bool {
	return r.Enabled && r.MinTopupAmount > 0
}

func (r GroupAccessRule) EffectiveBalanceOperator() string {
	if strings.ToLower(strings.TrimSpace(r.BalanceOperator)) == BalanceCompareGte {
		return BalanceCompareGte
	}
	return BalanceCompareGt
}

func (r GroupAccessRule) EffectiveMatchMode() string {
	if strings.ToLower(strings.TrimSpace(r.MatchMode)) == "any" {
		return "any"
	}
	return "all"
}

func (m GroupAccessMetrics) Normalized() GroupAccessMetrics {
	if m.QuotaPerUnit <= 0 || math.IsNaN(m.QuotaPerUnit) || math.IsInf(m.QuotaPerUnit, 0) {
		m.QuotaPerUnit = 500000
	}
	return m
}

func HasActiveGroupAccessRules() bool {
	return activeGroupAccessRules.Load()
}

func NeedsAccountStatsForGroupAccess() bool {
	return groupAccessNeedsStats.Load()
}

func NeedsTopupAmountForGroupAccess() bool {
	return groupAccessNeedsTopupTotal.Load()
}

func GetGroupAccessRulesCopy() map[string]GroupAccessRule {
	return groupAccessRulesMap.ReadAll()
}

func GetGroupAccessRule(group string) (GroupAccessRule, bool) {
	trimmed := strings.TrimSpace(group)
	if trimmed == "" {
		return GroupAccessRule{}, false
	}
	return groupAccessRulesMap.Get(trimmed)
}

func GroupAccessRules2JSONString() string {
	return groupAccessRulesMap.MarshalJSONString()
}

func publishGroupAccessRules(rules map[string]GroupAccessRule) {
	var active, needsStats, needsTopup bool
	for _, rule := range rules {
		if !rule.Enabled {
			continue
		}
		active = true
		needsStats = needsStats || rule.NeedsAccountStats()
		needsTopup = needsTopup || rule.NeedsTopupAmount()
	}
	groupAccessRulesUpdateMu.Lock()
	defer groupAccessRulesUpdateMu.Unlock()
	groupAccessRulesMap.ReplaceAll(rules)
	groupAccessNeedsStats.Store(needsStats)
	groupAccessNeedsTopupTotal.Store(needsTopup)
	activeGroupAccessRules.Store(active)
}

func normalizeGroupAccessRule(name string, rule GroupAccessRule) (GroupAccessRule, bool, error) {
	rule.MatchMode = strings.ToLower(strings.TrimSpace(rule.MatchMode))
	switch rule.MatchMode {
	case "":
		rule.MatchMode = "all"
	case "all", "any":
	default:
		return GroupAccessRule{}, false, fmt.Errorf("access rule match_mode for pricing group %q must be all or any", name)
	}

	rule.BalanceOperator = strings.ToLower(strings.TrimSpace(rule.BalanceOperator))
	switch rule.BalanceOperator {
	case "":
		if rule.MinBalance > 0 {
			rule.BalanceOperator = BalanceCompareGt
		}
	case BalanceCompareGt, BalanceCompareGte:
	default:
		return GroupAccessRule{}, false, fmt.Errorf("access rule balance_operator for pricing group %q must be gt or gte", name)
	}

	const limit = 1_000_000_000
	if math.IsNaN(rule.MinBalance) || math.IsInf(rule.MinBalance, 0) || rule.MinBalance < 0 || rule.MinBalance > limit ||
		math.IsNaN(rule.MinUsedQuota) || math.IsInf(rule.MinUsedQuota, 0) || rule.MinUsedQuota < 0 || rule.MinUsedQuota > limit ||
		math.IsNaN(rule.MinTopupAmount) || math.IsInf(rule.MinTopupAmount, 0) || rule.MinTopupAmount < 0 || rule.MinTopupAmount > limit ||
		rule.MinRequestCount < 0 || rule.MinRequestCount > limit ||
		rule.MinAffCount < 0 || rule.MinAffCount > limit {
		return GroupAccessRule{}, false, fmt.Errorf("access rule thresholds for pricing group %q must be finite and between 0 and %d", name, limit)
	}

	if rule.MinBalance == 0 {
		rule.BalanceOperator = ""
	}
	if rule.Enabled && !rule.HasThreshold() {
		return GroupAccessRule{}, false, fmt.Errorf("access rule for pricing group %q requires at least one positive threshold", name)
	}
	if !rule.Enabled && !rule.HasThreshold() {
		return GroupAccessRule{}, false, nil
	}
	return rule, true, nil
}

func ValidateGroupAccessRulesJSON(jsonStr string) (map[string]GroupAccessRule, error) {
	trimmed := strings.TrimSpace(jsonStr)
	if trimmed == "" {
		return map[string]GroupAccessRule{}, nil
	}
	var raw map[string]common.RawMessage
	if err := common.UnmarshalJsonStr(trimmed, &raw); err != nil {
		return nil, fmt.Errorf("invalid group access rules JSON: %w", err)
	}
	if raw == nil {
		return nil, errors.New("group access rules must be a JSON object")
	}

	if len(gjson.Get(trimmed, "@keys").Array()) != len(raw) {
		return nil, errors.New("duplicate group access rule")
	}
	rules := make(map[string]GroupAccessRule, len(raw))
	for name, entry := range raw {
		var fields map[string]common.RawMessage
		if err := common.Unmarshal(entry, &fields); err != nil || fields == nil ||
			len(gjson.GetBytes(entry, "@keys").Array()) != len(fields) {
			return nil, fmt.Errorf("invalid access rule for %q", name)
		}
		rule := GroupAccessRule{ExemptAdmin: true}
		targets := map[string]any{
			"enabled": &rule.Enabled, "exempt_admin": &rule.ExemptAdmin,
			"match_mode": &rule.MatchMode, "balance_operator": &rule.BalanceOperator,
			"min_balance": &rule.MinBalance, "min_used_quota": &rule.MinUsedQuota,
			"min_topup_amount":  &rule.MinTopupAmount,
			"min_request_count": &rule.MinRequestCount, "min_aff_count": &rule.MinAffCount,
		}
		for key, value := range fields {
			dst := targets[key]
			if dst == nil || string(value) == "null" || common.Unmarshal(value, dst) != nil {
				return nil, fmt.Errorf("invalid access rule field %q for %q", key, name)
			}
			if n, ok := dst.(*float64); ok {
				// The option and browser both round-trip through a JSON number.
				d, err := decimal.NewFromString(string(value))
				if err != nil || math.IsNaN(*n) || math.IsInf(*n, 0) || d.Exponent() < -400 ||
					d.Exponent() > 308 || !d.Equal(decimal.NewFromFloat(*n)) {
					return nil, fmt.Errorf("invalid threshold precision for %q in %q", key, name)
				}
			}
		}
		rules[name] = rule
	}
	return normalizeGroupAccessRules(rules)
}

func normalizeGroupAccessRules(rules map[string]GroupAccessRule) (map[string]GroupAccessRule, error) {
	normalized := make(map[string]GroupAccessRule, len(rules))
	seen := make(map[string]bool, len(rules))
	for rawName, rule := range rules {
		name := strings.TrimSpace(rawName)
		if name == "" {
			return nil, errors.New("pricing group name cannot be empty in group access rules")
		}
		if name == "auto" || name == "all" {
			return nil, fmt.Errorf("pricing group name %q is reserved in group access rules", name)
		}
		if seen[name] {
			return nil, fmt.Errorf("duplicate pricing group name in group access rules: %s", name)
		}
		seen[name] = true
		clean, keep, err := normalizeGroupAccessRule(name, rule)
		if err != nil {
			return nil, err
		}
		if keep {
			normalized[name] = clean
		}
	}
	return normalized, nil
}

func UpdateGroupAccessRulesFromMap(rules map[string]GroupAccessRule) error {
	normalized, err := normalizeGroupAccessRules(rules)
	if err != nil {
		return err
	}
	publishGroupAccessRules(normalized)
	return nil
}

func UpdateGroupAccessRulesByJSONString(jsonStr string) error {
	normalized, err := ValidateGroupAccessRulesJSON(jsonStr)
	if err != nil {
		return err
	}
	publishGroupAccessRules(normalized)
	return nil
}

func quotaToDisplayUSD(quota int64, quotaPerUnit float64) float64 {
	quotaPerUnit = GroupAccessMetrics{QuotaPerUnit: quotaPerUnit}.Normalized().QuotaPerUnit
	value := decimal.NewFromInt(quota).Rat()
	val, _ := value.Quo(value, decimal.NewFromFloat(quotaPerUnit).Rat()).Float64()
	if math.IsInf(val, 0) {
		return math.Copysign(math.MaxFloat64, val)
	}
	return val
}

// EvaluateGroupAccess evaluates whether a user meets the access rule for a
// pricing group. Disabled or missing rules always allow access.
func EvaluateGroupAccess(rule GroupAccessRule, exists bool, metrics GroupAccessMetrics) GroupAccessEvalResult {
	if !exists || !rule.Enabled {
		return GroupAccessEvalResult{Allowed: true}
	}
	ruleCopy, _, err := normalizeGroupAccessRule("", rule)
	if err != nil {
		return GroupAccessEvalResult{}
	}
	if ruleCopy.ExemptAdmin && metrics.UserRole >= common.RoleAdminUser {
		return GroupAccessEvalResult{
			Allowed: true,
			Exempt:  true,
			Rule:    &ruleCopy,
		}
	}
	m := metrics.Normalized()
	unitDec := decimal.NewFromFloat(m.QuotaPerUnit)
	active, passed := 0, 0
	var unmet []GroupAccessCondition

	if ruleCopy.MinBalance > 0 {
		active++
		op := ruleCopy.EffectiveBalanceOperator()
		balanceDec := decimal.NewFromInt(m.BalanceQuota)
		thresholdDec := decimal.NewFromFloat(ruleCopy.MinBalance).Mul(unitDec)
		var ok bool
		if op == BalanceCompareGte {
			ok = balanceDec.GreaterThanOrEqual(thresholdDec)
		} else {
			ok = balanceDec.GreaterThan(thresholdDec)
		}
		if ok {
			passed++
		} else {
			unmet = append(unmet, GroupAccessCondition{
				Metric:   GroupAccessMetricBalance,
				Operator: op,
				Required: ruleCopy.MinBalance,
				Current:  quotaToDisplayUSD(m.BalanceQuota, m.QuotaPerUnit),
			})
		}
	}

	if ruleCopy.MinUsedQuota > 0 {
		active++
		usedDec := decimal.NewFromInt(m.UsedQuota)
		thresholdDec := decimal.NewFromFloat(ruleCopy.MinUsedQuota).Mul(unitDec)
		if usedDec.GreaterThanOrEqual(thresholdDec) {
			passed++
		} else {
			unmet = append(unmet, GroupAccessCondition{
				Metric:   GroupAccessMetricUsedQuota,
				Operator: BalanceCompareGte,
				Required: ruleCopy.MinUsedQuota,
				Current:  quotaToDisplayUSD(m.UsedQuota, m.QuotaPerUnit),
			})
		}
	}

	if ruleCopy.MinTopupAmount > 0 {
		active++
		topupValid := !math.IsNaN(m.TopupAmount) && !math.IsInf(m.TopupAmount, 0)
		required := decimal.NewFromFloat(ruleCopy.MinTopupAmount)
		ok := topupValid && decimal.NewFromFloat(m.TopupAmount).GreaterThanOrEqual(required)
		if m.TopupQuota != nil {
			ok = m.TopupQuota.GreaterThanOrEqual(required.Mul(unitDec))
		}
		if ok {
			passed++
		} else {
			currentTopup := 0.0
			if topupValid {
				currentTopup = m.TopupAmount
			}
			unmet = append(unmet, GroupAccessCondition{
				Metric:   GroupAccessMetricTopupAmount,
				Operator: BalanceCompareGte,
				Required: ruleCopy.MinTopupAmount,
				Current:  currentTopup,
			})
		}
	}

	if ruleCopy.MinRequestCount > 0 {
		active++
		if m.RequestCount >= ruleCopy.MinRequestCount {
			passed++
		} else {
			unmet = append(unmet, GroupAccessCondition{
				Metric:   GroupAccessMetricRequestCount,
				Operator: BalanceCompareGte,
				Required: float64(ruleCopy.MinRequestCount),
				Current:  float64(m.RequestCount),
			})
		}
	}

	if ruleCopy.MinAffCount > 0 {
		active++
		if m.AffCount >= ruleCopy.MinAffCount {
			passed++
		} else {
			unmet = append(unmet, GroupAccessCondition{
				Metric:   GroupAccessMetricAffCount,
				Operator: BalanceCompareGte,
				Required: float64(ruleCopy.MinAffCount),
				Current:  float64(m.AffCount),
			})
		}
	}

	var allowed bool
	if ruleCopy.EffectiveMatchMode() == "any" {
		allowed = passed > 0
	} else {
		allowed = active > 0 && passed == active
	}

	result := GroupAccessEvalResult{
		Allowed: allowed,
		Rule:    &ruleCopy,
	}
	if !allowed {
		result.UnmetConditions = unmet
	}
	return result
}
