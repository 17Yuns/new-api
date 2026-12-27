package ratio_setting

import (
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
	"github.com/QuantumNous/new-api/types"
	"github.com/shopspring/decimal"
)

const (
	UserGroupOptionKey = "user_group_setting.groups"
	MaxGroupRatioValue = 1000.0

	GroupRatioModeMultiply = "multiply"
	GroupRatioModeOverride = "override"
)

// UserGroupConfig defines a user membership / tier group completely decoupled
// from channel/pricing groups.
type UserGroupConfig struct {
	Description           string   `json:"description"`
	DiscountRatio         float64  `json:"discount_ratio"`
	TopupRatio            float64  `json:"topup_ratio"`
	DefaultPricingGroup   string   `json:"default_pricing_group"`
	ExtraPricingGroups    []string `json:"extra_pricing_groups,omitempty"`
	ExcludedPricingGroups []string `json:"excluded_pricing_groups,omitempty"`
}

type UserGroupSetting struct {
	Groups *types.RWMap[string, UserGroupConfig] `json:"groups"`
}

// ResolvedGroupRatio is the single-source-of-truth output for billing,
// pricing display, and consume logs.
type ResolvedGroupRatio struct {
	EffectiveRatio    float64
	UserGroup         string
	PricingGroup      string
	UserGroupDiscount float64
	PricingGroupRatio float64
	SpecialRatio      float64
	HasSpecialRatio   bool
	Mode              string
}

var defaultUserGroups = map[string]UserGroupConfig{
	"default": {
		Description:         "Default user group",
		DiscountRatio:       1,
		TopupRatio:          1,
		DefaultPricingGroup: "default",
	},
	"vip": {
		Description:         "VIP user group",
		DiscountRatio:       0.8,
		TopupRatio:          1,
		DefaultPricingGroup: "default",
	},
}

var (
	userGroupMap     = types.NewRWMap[string, UserGroupConfig]()
	userGroupSetting UserGroupSetting
)

func init() {
	userGroupMap.AddAll(defaultUserGroups)
	userGroupSetting = UserGroupSetting{
		Groups: userGroupMap,
	}
	config.GlobalConfig.Register("user_group_setting", &userGroupSetting)
}

func GetUserGroupSetting() *UserGroupSetting {
	return &userGroupSetting
}

func GetUserGroupsCopy() map[string]UserGroupConfig {
	raw := userGroupMap.ReadAll()
	copied := make(map[string]UserGroupConfig, len(raw))
	for k, cfg := range raw {
		cfg.ExtraPricingGroups = slices.Clone(cfg.ExtraPricingGroups)
		cfg.ExcludedPricingGroups = slices.Clone(cfg.ExcludedPricingGroups)
		copied[k] = cfg
	}
	return copied
}

func GetUserGroupNames() []string {
	raw := userGroupMap.ReadAll()
	names := make([]string, 0, len(raw))
	for name := range raw {
		names = append(names, name)
	}
	slices.Sort(names)
	return names
}

func GetUserGroupConfig(name string) (UserGroupConfig, bool) {
	cfg, ok := userGroupMap.Get(strings.TrimSpace(name))
	if !ok {
		return UserGroupConfig{}, false
	}
	cfg.ExtraPricingGroups = slices.Clone(cfg.ExtraPricingGroups)
	cfg.ExcludedPricingGroups = slices.Clone(cfg.ExcludedPricingGroups)
	return cfg, true
}

func ContainsUserGroup(name string) bool {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return false
	}
	_, ok := userGroupMap.Get(trimmed)
	return ok
}

func GetUserGroupDiscountRatio(name string) float64 {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return 1
	}
	cfg, ok := userGroupMap.Get(trimmed)
	if !ok {
		return 1
	}
	if !isValidNonNegativeRatio(cfg.DiscountRatio) {
		return 1
	}
	return cfg.DiscountRatio
}

func GetUserGroupTopupRatio(name string) (float64, bool) {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return 1, false
	}
	cfg, ok := userGroupMap.Get(trimmed)
	if !ok || !isValidPositiveRatio(cfg.TopupRatio) {
		return 1, false
	}
	return cfg.TopupRatio, true
}

func UserGroups2JSONString() string {
	return userGroupMap.MarshalJSONString()
}

func SyncTopupGroupRatioFromUserGroups() {
	groups := userGroupMap.ReadAll()
	ratios := make(map[string]float64, len(groups))
	for name, cfg := range groups {
		if isValidPositiveRatio(cfg.TopupRatio) {
			ratios[name] = cfg.TopupRatio
		} else {
			ratios[name] = 1
		}
	}
	common.UpdateTopupGroupRatioFromMap(ratios)
}

func UpdateUserGroupsFromMap(groups map[string]UserGroupConfig) {
	normalized := make(map[string]UserGroupConfig, len(groups))
	for name, cfg := range groups {
		trimmed := strings.TrimSpace(name)
		if trimmed == "" {
			continue
		}
		if cfg.TopupRatio <= 0 || math.IsNaN(cfg.TopupRatio) || math.IsInf(cfg.TopupRatio, 0) {
			cfg.TopupRatio = 1
		}
		if cfg.DiscountRatio < 0 || math.IsNaN(cfg.DiscountRatio) || math.IsInf(cfg.DiscountRatio, 0) {
			cfg.DiscountRatio = 1
		}
		cfg.DefaultPricingGroup = strings.TrimSpace(cfg.DefaultPricingGroup)
		if cfg.DefaultPricingGroup == "" {
			cfg.DefaultPricingGroup = "default"
		}
		cfg.ExtraPricingGroups = normalizeGroupList(cfg.ExtraPricingGroups)
		cfg.ExcludedPricingGroups = normalizeGroupList(cfg.ExcludedPricingGroups)
		normalized[trimmed] = cfg
	}
	if _, ok := normalized["default"]; !ok {
		normalized["default"] = defaultUserGroups["default"]
	}
	userGroupMap.Clear()
	userGroupMap.AddAll(normalized)
	SyncTopupGroupRatioFromUserGroups()
}

func UpdateUserGroupsByJSONString(jsonStr string) error {
	normalized, err := ValidateUserGroupsJSON(jsonStr, false)
	if err != nil {
		return err
	}
	UpdateUserGroupsFromMap(normalized)
	return nil
}

func ValidateUserGroupsJSON(jsonStr string, checkPricingGroupExists bool) (map[string]UserGroupConfig, error) {
	raw := make(map[string]UserGroupConfig)
	if err := common.UnmarshalJsonStr(jsonStr, &raw); err != nil {
		return nil, fmt.Errorf("invalid user groups JSON: %w", err)
	}
	if len(raw) == 0 {
		return nil, errors.New("user groups cannot be empty")
	}

	normalized := make(map[string]UserGroupConfig, len(raw))
	for rawName, cfg := range raw {
		name := strings.TrimSpace(rawName)
		if name == "" {
			return nil, errors.New("user group name cannot be empty")
		}
		if name == "auto" || name == "all" {
			return nil, fmt.Errorf("user group name %q is reserved", name)
		}
		if _, dup := normalized[name]; dup {
			return nil, fmt.Errorf("duplicate user group name: %s", name)
		}
		if !isValidNonNegativeRatio(cfg.DiscountRatio) {
			return nil, fmt.Errorf("discount_ratio for user group %q must be between 0 and %g", name, MaxGroupRatioValue)
		}
		topupRatio := cfg.TopupRatio
		if topupRatio == 0 {
			topupRatio = 1
		}
		if !isValidPositiveRatio(topupRatio) {
			return nil, fmt.Errorf("topup_ratio for user group %q must be greater than 0 and at most %g", name, MaxGroupRatioValue)
		}
		cfg.TopupRatio = topupRatio

		defaultPricing := strings.TrimSpace(cfg.DefaultPricingGroup)
		if defaultPricing == "" {
			defaultPricing = "default"
		}
		if defaultPricing == "auto" || defaultPricing == "all" {
			return nil, fmt.Errorf("default_pricing_group for user group %q cannot be %q", name, defaultPricing)
		}
		if checkPricingGroupExists && !ContainsGroupRatio(defaultPricing) {
			return nil, fmt.Errorf("default_pricing_group %q for user group %q does not exist in pricing groups", defaultPricing, name)
		}
		cfg.DefaultPricingGroup = defaultPricing
		cfg.Description = strings.TrimSpace(cfg.Description)
		cfg.ExtraPricingGroups = normalizeGroupList(cfg.ExtraPricingGroups)
		cfg.ExcludedPricingGroups = normalizeGroupList(cfg.ExcludedPricingGroups)

		for _, excluded := range cfg.ExcludedPricingGroups {
			if slices.Contains(cfg.ExtraPricingGroups, excluded) {
				return nil, fmt.Errorf("pricing group %q cannot be in both extra_pricing_groups and excluded_pricing_groups for user group %q", excluded, name)
			}
		}
		normalized[name] = cfg
	}

	if _, hasDefault := normalized["default"]; !hasDefault {
		return nil, errors.New("default user group is required")
	}

	return normalized, nil
}

// ResolveGroupRatio computes the effective billing multiplier for a pair of
// (userGroup, pricingGroup).
//
// Precedence:
//  1. Explicit per-pair override in GroupGroupRatio[userGroup][pricingGroup].
//  2. Exact decimal product: UserGroup[userGroup].DiscountRatio × PricingGroup[pricingGroup].Ratio.
func ResolveGroupRatio(userGroup, pricingGroup string) ResolvedGroupRatio {
	ug := strings.TrimSpace(userGroup)
	pg := strings.TrimSpace(pricingGroup)
	userDiscount := GetUserGroupDiscountRatio(ug)
	pricingRatio := GetGroupRatio(pg)

	if specialRatio, ok := GetGroupGroupRatio(ug, pg); ok && isValidNonNegativeRatio(specialRatio) {
		return ResolvedGroupRatio{
			EffectiveRatio:    specialRatio,
			UserGroup:         ug,
			PricingGroup:      pg,
			UserGroupDiscount: userDiscount,
			PricingGroupRatio: pricingRatio,
			SpecialRatio:      specialRatio,
			HasSpecialRatio:   true,
			Mode:              GroupRatioModeOverride,
		}
	}

	effectiveDec := decimal.NewFromFloat(userDiscount).Mul(decimal.NewFromFloat(pricingRatio))
	effective, _ := effectiveDec.Float64()
	if math.IsNaN(effective) || math.IsInf(effective, 0) || effective < 0 {
		common.SysError(common.LogText("invalid effective group ratio computed for userGroup=%s pricingGroup=%s (userDiscount=%g pricingRatio=%g); falling back to pricingRatio", ug, pg, userDiscount, pricingRatio))
		effective = pricingRatio
		if math.IsNaN(effective) || math.IsInf(effective, 0) || effective < 0 {
			effective = 1
		}
	}

	return ResolvedGroupRatio{
		EffectiveRatio:    effective,
		UserGroup:         ug,
		PricingGroup:      pg,
		UserGroupDiscount: userDiscount,
		PricingGroupRatio: pricingRatio,
		SpecialRatio:      -1,
		HasSpecialRatio:   false,
		Mode:              GroupRatioModeMultiply,
	}
}

func (r ResolvedGroupRatio) ToGroupRatioInfo() types.GroupRatioInfo {
	return types.GroupRatioInfo{
		GroupRatio:        r.EffectiveRatio,
		GroupSpecialRatio: r.SpecialRatio,
		HasSpecialRatio:   r.HasSpecialRatio,
		UserGroup:         r.UserGroup,
		UsingGroup:        r.PricingGroup,
		UserGroupDiscount: r.UserGroupDiscount,
		PricingGroupRatio: r.PricingGroupRatio,
		Mode:              r.Mode,
	}
}

func isValidNonNegativeRatio(v float64) bool {
	return !math.IsNaN(v) && !math.IsInf(v, 0) && v >= 0 && v <= MaxGroupRatioValue
}

func isValidPositiveRatio(v float64) bool {
	return !math.IsNaN(v) && !math.IsInf(v, 0) && v > 0 && v <= MaxGroupRatioValue
}

func normalizeGroupList(items []string) []string {
	if len(items) == 0 {
		return nil
	}
	seen := make(map[string]struct{}, len(items))
	result := make([]string, 0, len(items))
	for _, item := range items {
		trimmed := strings.TrimSpace(item)
		if trimmed == "" {
			continue
		}
		if _, ok := seen[trimmed]; ok {
			continue
		}
		seen[trimmed] = struct{}{}
		result = append(result, trimmed)
	}
	if len(result) == 0 {
		return nil
	}
	return result
}
