package ratio_setting

import (
	"cmp"
	"errors"
	"fmt"
	"math"
	"regexp"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"unicode/utf8"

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

type UserGroupBadge struct {
	Label         string `json:"label,omitempty"`
	Icon          string `json:"icon,omitempty"`
	Style         string `json:"style,omitempty"`
	Color         string `json:"color,omitempty"`
	GradientFrom  string `json:"gradient_from,omitempty"`
	GradientVia   string `json:"gradient_via,omitempty"`
	GradientTo    string `json:"gradient_to,omitempty"`
	GradientAngle int    `json:"gradient_angle,omitempty"`
	TextColor     string `json:"text_color,omitempty"`
	AvatarMode    string `json:"avatar_mode,omitempty"`
}

type UserGroupAutoPromote struct {
	Enabled             bool     `json:"enabled"`
	Priority            int      `json:"priority,omitempty"`
	MatchMode           string   `json:"match_mode,omitempty"`
	MinUsedQuota        float64  `json:"min_used_quota,omitempty"`
	MinTopupAmount      float64  `json:"min_topup_amount,omitempty"`
	MinRequestCount     int      `json:"min_request_count,omitempty"`
	MinAffCount         int      `json:"min_aff_count,omitempty"`
	AllowedSourceGroups []string `json:"allowed_source_groups,omitempty"`
}

// UserGroupConfig defines a user membership / tier group completely decoupled
// from channel/pricing groups.
type UserGroupConfig struct {
	WalletConcurrency     int                   `json:"wallet_concurrency,omitempty"`
	RequestLimit          int                   `json:"request_limit,omitempty"`
	RequestWindowMinutes  int                   `json:"request_window_minutes,omitempty"`
	Description           string                `json:"description"`
	DiscountRatio         float64               `json:"discount_ratio"`
	TopupRatio            float64               `json:"topup_ratio"`
	DefaultPricingGroup   string                `json:"default_pricing_group"`
	ExtraPricingGroups    []string              `json:"extra_pricing_groups,omitempty"`
	ExcludedPricingGroups []string              `json:"excluded_pricing_groups,omitempty"`
	Badge                 *UserGroupBadge       `json:"badge,omitempty"`
	AutoPromote           *UserGroupAutoPromote `json:"auto_promote,omitempty"`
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
	userGroupMap           = types.NewRWMap[string, UserGroupConfig]()
	userGroupSetting       UserGroupSetting
	userGroupUpdateMu      sync.Mutex
	badgeHexColor          = regexp.MustCompile(`^#([0-9a-f]{3}|[0-9a-f]{6})$`)
	activeAutoPromoteRules atomic.Bool
	autoPromoteNeedsTopup  atomic.Bool
)

func init() {
	// Keep the legacy top-up ratios intact until persisted settings are loaded.
	publishUserGroups(defaultUserGroups, false)
	userGroupSetting = UserGroupSetting{
		Groups: userGroupMap,
	}
	config.GlobalConfig.Register("user_group_setting", &userGroupSetting)
}

func GetUserGroupSetting() *UserGroupSetting {
	return &userGroupSetting
}

func (cfg UserGroupConfig) clone() UserGroupConfig {
	cfg.ExtraPricingGroups = slices.Clone(cfg.ExtraPricingGroups)
	cfg.ExcludedPricingGroups = slices.Clone(cfg.ExcludedPricingGroups)
	if cfg.Badge != nil {
		badge := *cfg.Badge
		cfg.Badge = &badge
	}
	if cfg.AutoPromote != nil {
		ap := *cfg.AutoPromote
		ap.AllowedSourceGroups = slices.Clone(ap.AllowedSourceGroups)
		cfg.AutoPromote = &ap
	}
	return cfg
}

func GetUserGroupsCopy() map[string]UserGroupConfig {
	copied := userGroupMap.ReadAll()
	for k, cfg := range copied {
		copied[k] = cfg.clone()
	}
	return copied
}

func GetUserGroupBadgesCopy() map[string]UserGroupBadge {
	badges := make(map[string]UserGroupBadge)
	for name, cfg := range userGroupMap.ReadAll() {
		if cfg.Badge != nil {
			badges[name] = *cfg.Badge
		}
	}
	return badges
}

func HasActiveAutoPromoteRules() bool {
	return activeAutoPromoteRules.Load()
}

func NeedsTopupAmountForAutoPromote() bool {
	return autoPromoteNeedsTopup.Load()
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
	return cfg.clone(), true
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

func UpdateUserGroupsFromMap(groups map[string]UserGroupConfig) error {
	normalized := make(map[string]UserGroupConfig, len(groups))
	for name, cfg := range groups {
		trimmed := strings.TrimSpace(name)
		if trimmed == "" {
			continue
		}
		if trimmed == "auto" || trimmed == "all" {
			return fmt.Errorf("user group name %q is reserved", trimmed)
		}
		if _, exists := normalized[trimmed]; exists {
			return fmt.Errorf("duplicate user group name: %s", trimmed)
		}
		if err := cfg.normalizeMembership(trimmed); err != nil {
			return err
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
	publishUserGroups(normalized, true)
	return nil
}

func publishUserGroups(groups map[string]UserGroupConfig, syncTopupRatios bool) {
	var active, needsTopup bool
	for _, cfg := range groups {
		if ap := cfg.AutoPromote; ap != nil && ap.Enabled {
			active = true
			needsTopup = needsTopup || ap.MinTopupAmount > 0
		}
	}
	userGroupUpdateMu.Lock()
	defer userGroupUpdateMu.Unlock()
	userGroupMap.ReplaceAll(groups)
	autoPromoteNeedsTopup.Store(needsTopup)
	activeAutoPromoteRules.Store(active)
	if syncTopupRatios {
		SyncTopupGroupRatioFromUserGroups()
	}
}

func UpdateUserGroupsByJSONString(jsonStr string) error {
	normalized, err := ValidateUserGroupsJSON(jsonStr, false)
	if err != nil {
		return err
	}
	publishUserGroups(normalized, true)
	return nil
}

func ValidateUserGroupsJSON(jsonStr string, checkPricingGroupExists bool) (map[string]UserGroupConfig, error) {
	// Missing and null must not decode to the explicitly free discount 0.
	var raw map[string]struct {
		UserGroupConfig
		Discount *float64 `json:"discount_ratio"`
	}
	if err := common.UnmarshalJsonStr(jsonStr, &raw); err != nil {
		return nil, fmt.Errorf("invalid user groups JSON: %w", err)
	}
	if len(raw) == 0 {
		return nil, errors.New("user groups cannot be empty")
	}

	normalized := make(map[string]UserGroupConfig, len(raw))
	for rawName, entry := range raw {
		cfg := entry.UserGroupConfig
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
		if entry.Discount == nil || !isValidNonNegativeRatio(*entry.Discount) {
			return nil, fmt.Errorf("discount_ratio for user group %q must be between 0 and %g", name, MaxGroupRatioValue)
		}
		cfg.DiscountRatio = *entry.Discount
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
		if err := cfg.normalizeMembership(name); err != nil {
			return nil, err
		}
		normalized[name] = cfg
	}

	if _, hasDefault := normalized["default"]; !hasDefault {
		return nil, errors.New("default user group is required")
	}

	return normalized, nil
}

// Copy nested values before normalization so callers retain ownership of the input.
func (cfg *UserGroupConfig) normalizeMembership(name string) error {
	if cfg.WalletConcurrency < 0 || cfg.RequestLimit < 0 || cfg.RequestWindowMinutes < 0 || cfg.RequestWindowMinutes > math.MaxInt64/60000000000 || (cfg.RequestLimit > 0 && cfg.RequestWindowMinutes == 0) {
		return fmt.Errorf("invalid account limits for group %q", name)
	}
	if cfg.Badge != nil {
		b := *cfg.Badge
		b.Label = strings.TrimSpace(b.Label)
		if utf8.RuneCountInString(b.Label) > 32 {
			return fmt.Errorf("badge label for user group %q must be at most 32 characters", name)
		}
		b.Icon = strings.ToLower(strings.TrimSpace(b.Icon))
		switch b.Icon {
		case "", "crown", "gem", "sparkles", "flame", "star", "shield", "zap", "award", "rocket", "medal":
		default:
			return fmt.Errorf("invalid badge icon for user group %q", name)
		}
		b.Style = strings.ToLower(strings.TrimSpace(b.Style))
		switch b.Style {
		case "", "default", "solid", "gradient", "outline", "glow", "shimmer":
		default:
			return fmt.Errorf("invalid badge style for user group %q", name)
		}
		b.AvatarMode = strings.ToLower(strings.TrimSpace(b.AvatarMode))
		switch b.AvatarMode {
		case "", "none", "ring", "fill":
		default:
			return fmt.Errorf("invalid badge avatar_mode for user group %q", name)
		}
		for _, color := range []*string{&b.Color, &b.GradientFrom, &b.GradientVia, &b.GradientTo, &b.TextColor} {
			*color = strings.ToLower(strings.TrimSpace(*color))
			if *color != "" && !badgeHexColor.MatchString(*color) {
				return fmt.Errorf("badge colors for user group %q must use #RGB or #RRGGBB", name)
			}
		}
		if b.GradientAngle < 0 || b.GradientAngle > 360 {
			return fmt.Errorf("badge gradient_angle for user group %q must be between 0 and 360", name)
		}
		hasGradient := b.GradientFrom != "" || b.GradientVia != "" || b.GradientTo != ""
		if b.GradientAngle == 0 && (b.Style == "gradient" || b.Style == "shimmer" || (b.Style == "glow" && hasGradient)) {
			b.GradientAngle = 135
		}
		if b.Label == "" && b.Icon == "" && (b.Style == "" || b.Style == "default") &&
			b.Color == "" && !hasGradient && b.TextColor == "" && (b.AvatarMode == "" || b.AvatarMode == "none") {
			cfg.Badge = nil
		} else {
			cfg.Badge = &b
		}
	}

	if cfg.AutoPromote == nil {
		return nil
	}
	ap := *cfg.AutoPromote
	if ap.Priority < 0 || ap.Priority > 10000 {
		return fmt.Errorf("auto_promote priority for user group %q must be between 0 and 10000", name)
	}
	ap.MatchMode = strings.ToLower(strings.TrimSpace(ap.MatchMode))
	switch ap.MatchMode {
	case "":
		ap.MatchMode = "all"
	case "all", "any":
	default:
		return fmt.Errorf("auto_promote match_mode for user group %q must be all or any", name)
	}
	const limit = 1_000_000_000
	if math.IsNaN(ap.MinUsedQuota) || ap.MinUsedQuota < 0 || ap.MinUsedQuota > limit ||
		math.IsNaN(ap.MinTopupAmount) || ap.MinTopupAmount < 0 || ap.MinTopupAmount > limit ||
		ap.MinRequestCount < 0 || ap.MinRequestCount > limit || ap.MinAffCount < 0 || ap.MinAffCount > limit {
		return fmt.Errorf("auto_promote thresholds for user group %q must be finite and between 0 and %d", name, limit)
	}
	ap.AllowedSourceGroups = normalizeGroupList(ap.AllowedSourceGroups)
	for _, source := range ap.AllowedSourceGroups {
		if source == "auto" || source == "all" || source == name {
			return fmt.Errorf("invalid auto_promote source group %q for user group %q", source, name)
		}
	}
	if ap.Enabled && name == "default" {
		return errors.New("auto_promote cannot be enabled for the default user group")
	}
	if ap.Enabled && !ap.hasThreshold() {
		return fmt.Errorf("auto_promote for user group %q requires at least one positive threshold", name)
	}
	if !ap.Enabled && !ap.hasThreshold() && ap.Priority == 0 && len(ap.AllowedSourceGroups) == 0 {
		cfg.AutoPromote = nil
	} else {
		cfg.AutoPromote = &ap
	}
	return nil
}

func (ap UserGroupAutoPromote) hasThreshold() bool {
	return ap.MinUsedQuota > 0 || ap.MinTopupAmount > 0 || ap.MinRequestCount > 0 || ap.MinAffCount > 0
}

type UserPromotionMetrics struct {
	CurrentGroup string
	UsedQuota    int64
	QuotaPerUnit float64
	TopupAmount  float64
	RequestCount int
	AffCount     int
}

type AutoPromoteTierStatus struct {
	Name                string                `json:"name"`
	Description         string                `json:"description"`
	DiscountRatio       float64               `json:"discount_ratio"`
	TopupRatio          float64               `json:"topup_ratio"`
	Badge               *UserGroupBadge       `json:"badge,omitempty"`
	AutoPromote         *UserGroupAutoPromote `json:"auto_promote,omitempty"`
	EligibleFromCurrent bool                  `json:"eligible_from_current"`
	Qualified           bool                  `json:"qualified"`
}

// Normalized applies the same defaults to displayed and evaluated metrics.
func (m UserPromotionMetrics) Normalized() UserPromotionMetrics {
	m.CurrentGroup = cmp.Or(strings.TrimSpace(m.CurrentGroup), "default")
	if m.QuotaPerUnit <= 0 || math.IsNaN(m.QuotaPerUnit) || math.IsInf(m.QuotaPerUnit, 0) {
		m.QuotaPerUnit = 500000
	}
	return m
}

func (ap *UserGroupAutoPromote) eligibleFrom(current string, currentRule *UserGroupAutoPromote) bool {
	active := currentRule != nil && currentRule.Enabled
	if active && currentRule.Priority > ap.Priority {
		return false
	}
	if len(ap.AllowedSourceGroups) != 0 {
		return slices.Contains(ap.AllowedSourceGroups, current)
	}
	return current == "default" || (active && currentRule.Priority < ap.Priority)
}

func (ap *UserGroupAutoPromote) qualifies(m UserPromotionMetrics) bool {
	active, passed := 0, 0
	if ap.MinUsedQuota > 0 {
		active++
		if !math.IsInf(ap.MinUsedQuota, 0) && decimal.NewFromInt(m.UsedQuota).GreaterThanOrEqual(
			decimal.NewFromFloat(ap.MinUsedQuota).Mul(decimal.NewFromFloat(m.QuotaPerUnit))) {
			passed++
		}
	}
	if ap.MinTopupAmount > 0 {
		active++
		if !math.IsNaN(m.TopupAmount) && !math.IsInf(m.TopupAmount, 0) && !math.IsInf(ap.MinTopupAmount, 0) &&
			decimal.NewFromFloat(m.TopupAmount).GreaterThanOrEqual(decimal.NewFromFloat(ap.MinTopupAmount)) {
			passed++
		}
	}
	if ap.MinRequestCount > 0 {
		active++
		if m.RequestCount >= ap.MinRequestCount {
			passed++
		}
	}
	if ap.MinAffCount > 0 {
		active++
		if m.AffCount >= ap.MinAffCount {
			passed++
		}
	}
	if ap.MatchMode == "any" {
		return passed > 0
	}
	return active > 0 && passed == active
}

// EvaluateAutoPromotion selects a single target without sorting or building the profile response.
func EvaluateAutoPromotion(groups map[string]UserGroupConfig, metrics UserPromotionMetrics) (targetGroup string, ok bool) {
	m := metrics.Normalized()
	currentRule := groups[m.CurrentGroup].AutoPromote
	var best *UserGroupAutoPromote
	for name, cfg := range groups {
		ap := cfg.AutoPromote
		if name == m.CurrentGroup || ap == nil || !ap.Enabled || !ap.eligibleFrom(m.CurrentGroup, currentRule) || !ap.qualifies(m) {
			continue
		}
		if best == nil || cmp.Or(
			cmp.Compare(ap.Priority, best.Priority),
			cmp.Compare(ap.MinUsedQuota, best.MinUsedQuota),
			cmp.Compare(ap.MinTopupAmount, best.MinTopupAmount),
			cmp.Compare(ap.MinRequestCount, best.MinRequestCount),
			cmp.Compare(ap.MinAffCount, best.MinAffCount),
			cmp.Compare(targetGroup, name),
		) > 0 {
			targetGroup, best = name, ap
		}
	}
	return targetGroup, best != nil
}

func EvaluateAutoPromotionTiers(groups map[string]UserGroupConfig, metrics UserPromotionMetrics) []AutoPromoteTierStatus {
	m := metrics.Normalized()
	currentRule := groups[m.CurrentGroup].AutoPromote
	tiers := make([]AutoPromoteTierStatus, 0)
	for name, cfg := range groups {
		ap := cfg.AutoPromote
		if ap == nil || !ap.Enabled {
			continue
		}
		tiers = append(tiers, AutoPromoteTierStatus{
			Name:                name,
			Description:         cfg.Description,
			DiscountRatio:       cfg.DiscountRatio,
			TopupRatio:          cfg.TopupRatio,
			Badge:               cfg.Badge,
			AutoPromote:         ap,
			EligibleFromCurrent: name != m.CurrentGroup && ap.eligibleFrom(m.CurrentGroup, currentRule),
			Qualified:           ap.qualifies(m),
		})
	}
	slices.SortFunc(tiers, func(a, b AutoPromoteTierStatus) int {
		return cmp.Or(cmp.Compare(a.AutoPromote.Priority, b.AutoPromote.Priority),
			cmp.Compare(a.AutoPromote.MinUsedQuota, b.AutoPromote.MinUsedQuota), cmp.Compare(a.Name, b.Name))
	})
	return tiers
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
