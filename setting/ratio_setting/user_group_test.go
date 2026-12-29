package ratio_setting

import (
	"math"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestUserGroupBadgeAndAutoPromoteNormalization(t *testing.T) {
	original := GetUserGroupsCopy()
	t.Cleanup(func() { require.NoError(t, UpdateUserGroupsFromMap(original)) })
	label := strings.Repeat("星", 32)
	groups, err := ValidateUserGroupsJSON(`{
		"default":{"discount_ratio":1,"badge":{"style":" DEFAULT ","avatar_mode":"None","gradient_angle":90},"auto_promote":{"match_mode":"any"}},
		"silver":{"discount_ratio":0.9,"auto_promote":{"enabled":true,"min_used_quota":0.1}},
		"gold":{"discount_ratio":0.8,"topup_ratio":0.95,"badge":{"label":" `+label+` ","icon":" Crown ","style":" Gradient ","color":" #ABC ","gradient_from":"#ABCDEF","gradient_via":"#aBc","gradient_to":" #111 ","text_color":"#EEE","avatar_mode":" Ring "},
			"auto_promote":{"enabled":true,"priority":10000,"match_mode":" ANY ","min_topup_amount":1000000000,"allowed_source_groups":[" silver ","","silver","partner"]}}
	}`, false)
	require.NoError(t, err)
	assert.Nil(t, groups["default"].Badge)
	assert.Nil(t, groups["default"].AutoPromote)
	require.NotNil(t, groups["silver"].AutoPromote)
	assert.Equal(t, "all", groups["silver"].AutoPromote.MatchMode)
	badge := UserGroupBadge{Label: label, Icon: "crown", Style: "gradient", Color: "#abc",
		GradientFrom: "#abcdef", GradientVia: "#abc", GradientTo: "#111", GradientAngle: 135, TextColor: "#eee", AvatarMode: "ring"}
	rule := UserGroupAutoPromote{Enabled: true, Priority: 10000, MatchMode: "any", MinTopupAmount: 1_000_000_000, AllowedSourceGroups: []string{"silver", "partner"}}
	assert.Equal(t, &badge, groups["gold"].Badge)
	assert.Equal(t, &rule, groups["gold"].AutoPromote)

	groups["gold"].Badge.Color = " #ABC "
	groups["gold"].AutoPromote.MatchMode = " ANY "
	groups["gold"].AutoPromote.AllowedSourceGroups = []string{"silver", " partner ", "silver"}
	require.NoError(t, UpdateUserGroupsFromMap(groups))
	assert.True(t, HasActiveAutoPromoteRules())
	assert.True(t, NeedsTopupAmountForAutoPromote())
	assert.Equal(t, 0.95, common.GetTopupGroupRatio("gold"))
	config, ok := GetUserGroupConfig(" gold ")
	require.True(t, ok)
	assert.Equal(t, 0.8, config.DiscountRatio)
	assert.Equal(t, &badge, config.Badge)
	assert.Equal(t, &rule, config.AutoPromote)
	for _, cfg := range []UserGroupConfig{groups["gold"], config, GetUserGroupsCopy()["gold"]} {
		cfg.Badge.Icon = "gem"
		cfg.AutoPromote.Priority = 1
		cfg.AutoPromote.AllowedSourceGroups[0] = "default"
	}
	badges := GetUserGroupBadgesCopy()
	assert.Equal(t, map[string]UserGroupBadge{"gold": badge}, badges)
	delete(badges, "gold")
	assert.Equal(t, badge, GetUserGroupBadgesCopy()["gold"])
	stored, ok := GetUserGroupConfig("gold")
	require.True(t, ok)
	assert.Equal(t, &rule, stored.AutoPromote)
	assert.Equal(t, &badge, stored.Badge)
	groups["gold"].AutoPromote.Enabled = false
	require.NoError(t, UpdateUserGroupsFromMap(groups))
	assert.True(t, HasActiveAutoPromoteRules())
	assert.False(t, NeedsTopupAmountForAutoPromote())
	delete(groups, "silver")
	require.NoError(t, UpdateUserGroupsFromMap(groups))
	assert.False(t, HasActiveAutoPromoteRules())
	assert.False(t, NeedsTopupAmountForAutoPromote())
}

func TestUserGroupBadgeAndAutoPromoteValidation(t *testing.T) {
	for _, tc := range []struct{ field, value string }{
		{"badge", `{"label":"` + strings.Repeat("徽", 33) + `"}`},
		{"badge", `{"icon":"custom"}`},
		{"badge", `{"style":"blink"}`},
		{"badge", `{"avatar_mode":"border"}`},
		{"badge", `{"gradient_angle":-1}`},
		{"badge", `{"gradient_angle":361}`},
		{"badge", `{"color":"#fff;background:url(bad)"}`},
		{"badge", `{"gradient_from":"#abcd"}`},
		{"badge", `{"gradient_via":"#GGGGGG"}`},
		{"badge", `{"gradient_to":"red"}`},
		{"badge", `{"text_color":"000"}`},
		{"auto_promote", `{"enabled":true}`},
		{"auto_promote", `{"allowed_source_groups":[" gold "]}`},
		{"auto_promote", `{"allowed_source_groups":["auto"]}`},
		{"auto_promote", `{"allowed_source_groups":[" all "]}`},
		{"auto_promote", `{"priority":-1}`},
		{"auto_promote", `{"priority":10001}`},
		{"auto_promote", `{"match_mode":"one"}`},
		{"auto_promote", `{"min_used_quota":-0.01}`},
		{"auto_promote", `{"min_used_quota":1000000001}`},
		{"auto_promote", `{"min_topup_amount":-1}`},
		{"auto_promote", `{"min_topup_amount":1000000001}`},
		{"auto_promote", `{"min_request_count":-1}`},
		{"auto_promote", `{"min_request_count":1000000001}`},
		{"auto_promote", `{"min_aff_count":-1}`},
		{"auto_promote", `{"min_aff_count":1000000001}`},
	} {
		raw := `{"default":{"discount_ratio":1},"gold":{"discount_ratio":0.8,"` + tc.field + `":` + tc.value + `}}`
		_, err := ValidateUserGroupsJSON(raw, false)
		assert.ErrorContains(t, err, tc.field, raw)
	}
	_, err := ValidateUserGroupsJSON(`{"default":{"discount_ratio":1,"auto_promote":{"enabled":true,"min_aff_count":1}}}`, false)
	require.ErrorContains(t, err, "auto_promote cannot be enabled for the default user group")
	original := GetUserGroupsCopy()
	t.Cleanup(func() { require.NoError(t, UpdateUserGroupsFromMap(original)) })
	for _, cfg := range []UserGroupConfig{
		{Badge: &UserGroupBadge{Color: "var(--unsafe)"}},
		{AutoPromote: &UserGroupAutoPromote{Enabled: true, MinUsedQuota: math.NaN()}},
		{AutoPromote: &UserGroupAutoPromote{Enabled: true, MinTopupAmount: math.Inf(1)}},
	} {
		require.Error(t, UpdateUserGroupsFromMap(map[string]UserGroupConfig{"bad": cfg}))
		assert.Equal(t, original, GetUserGroupsCopy())
	}
}

func TestEvaluateAutoPromote(t *testing.T) {
	groups, err := ValidateUserGroupsJSON(`{
		"default":{"discount_ratio":1}, "partner":{"discount_ratio":1},
		"silver":{"discount_ratio":0.9,"auto_promote":{"enabled":true,"priority":1,"min_used_quota":0.07}},
		"gold":{"discount_ratio":0.8,"auto_promote":{"enabled":true,"priority":2,"min_request_count":10,"min_topup_amount":5}},
		"pro":{"discount_ratio":0.7,"auto_promote":{"enabled":true,"priority":3,"match_mode":"any","min_request_count":50,"min_aff_count":2,"allowed_source_groups":["gold","partner"]}}
	}`, false)
	require.NoError(t, err)
	for _, tc := range []struct {
		name    string
		metrics UserPromotionMetrics
		want    string
	}{
		{"one unit below", UserPromotionMetrics{UsedQuota: 34999}, ""},
		{"fallback unit boundary", UserPromotionMetrics{CurrentGroup: " ", UsedQuota: 35000}, "silver"},
		{"decimal product", UserPromotionMetrics{CurrentGroup: "default", QuotaPerUnit: 100, UsedQuota: 7}, "silver"},
		{"all needs both", UserPromotionMetrics{CurrentGroup: "silver", RequestCount: 10, TopupAmount: 4.99}, ""},
		{"silver to gold", UserPromotionMetrics{CurrentGroup: " silver ", RequestCount: 10, TopupAmount: 5}, "gold"},
		{"jump", UserPromotionMetrics{CurrentGroup: "default", UsedQuota: 35000, RequestCount: 10, TopupAmount: 5}, "gold"},
		{"any by invites", UserPromotionMetrics{CurrentGroup: "gold", AffCount: 2}, "pro"},
		{"any by requests", UserPromotionMetrics{CurrentGroup: "gold", RequestCount: 50}, "pro"},
		{"restricted source", UserPromotionMetrics{CurrentGroup: "default", AffCount: 2}, ""},
		{"existing tier", UserPromotionMetrics{CurrentGroup: "silver", UsedQuota: 35000}, ""},
		{"no downgrade", UserPromotionMetrics{CurrentGroup: "gold", UsedQuota: 35000}, ""},
		{"manual protected", UserPromotionMetrics{CurrentGroup: "partner", UsedQuota: 35000, RequestCount: 10, TopupAmount: 5}, ""},
		{"manual explicit", UserPromotionMetrics{CurrentGroup: "partner", AffCount: 2}, "pro"},
		{"unknown protected", UserPromotionMetrics{CurrentGroup: "subscription", UsedQuota: 35000}, ""},
		{"invalid total", UserPromotionMetrics{RequestCount: 10, TopupAmount: math.NaN()}, ""},
		{"infinite total", UserPromotionMetrics{RequestCount: 10, TopupAmount: math.Inf(1)}, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			target, ok := EvaluateAutoPromotion(groups, tc.metrics)
			assert.Equal(t, tc.want, target)
			assert.Equal(t, tc.want != "", ok)
		})
	}
	groups["silver"].AutoPromote.AllowedSourceGroups = []string{"gold"}
	_, ok := EvaluateAutoPromotion(groups, UserPromotionMetrics{CurrentGroup: "gold", UsedQuota: 35000})
	assert.False(t, ok, "explicit sources cannot override a priority downgrade")
	groups["silver"].AutoPromote.Priority = 2
	target, ok := EvaluateAutoPromotion(groups, UserPromotionMetrics{CurrentGroup: "gold", UsedQuota: 35000})
	assert.True(t, ok)
	assert.Equal(t, "silver", target)
}

func TestAutoPromoteOrderingAndTierStatus(t *testing.T) {
	groups := map[string]UserGroupConfig{
		"disabled": {AutoPromote: &UserGroupAutoPromote{Priority: 10, MinAffCount: 1}},
		"empty":    {AutoPromote: &UserGroupAutoPromote{Enabled: true, Priority: 9}},
	}
	for _, tc := range []struct {
		name              string
		priority          int
		used, topup       float64
		requests, invites int
	}{
		{"a", 1, 3, 3, 3, 3}, {"b", 2, 1, 3, 3, 3}, {"c", 2, 2, 1, 3, 3},
		{"d", 2, 2, 2, 1, 3}, {"e", 2, 2, 2, 2, 1}, {"g", 2, 2, 2, 2, 2}, {"f", 2, 2, 2, 2, 2},
	} {
		groups[tc.name] = UserGroupConfig{AutoPromote: &UserGroupAutoPromote{Enabled: true, Priority: tc.priority,
			MinUsedQuota: tc.used, MinTopupAmount: tc.topup, MinRequestCount: tc.requests, MinAffCount: tc.invites}}
	}
	m := UserPromotionMetrics{UsedQuota: 3, QuotaPerUnit: 1, TopupAmount: 3, RequestCount: 3, AffCount: 3}
	m.CurrentGroup = "b"
	tiers := EvaluateAutoPromotionTiers(groups, m)
	require.Len(t, tiers, 8)
	for i, name := range []string{"a", "b", "c", "d", "e", "f", "g", "empty"} {
		assert.Equal(t, name, tiers[i].Name)
		assert.Equal(t, name != "empty", tiers[i].Qualified)
		if name != "empty" {
			assert.False(t, tiers[i].EligibleFromCurrent)
		}
	}
	m.CurrentGroup = "default"
	for _, want := range []string{"f", "g", "e", "d", "c", "b", "a", ""} {
		got, ok := EvaluateAutoPromotion(groups, m)
		require.Equal(t, want, got)
		assert.Equal(t, want != "", ok)
		delete(groups, want)
	}
}

func TestResolveGroupRatio(t *testing.T) {
	origUserGroups := UserGroups2JSONString()
	origGroupRatio := GroupRatio2JSONString()
	origGroupGroupRatio := GroupGroupRatio2JSONString()
	t.Cleanup(func() {
		require.NoError(t, UpdateUserGroupsByJSONString(origUserGroups))
		require.NoError(t, UpdateGroupRatioByJSONString(origGroupRatio))
		require.NoError(t, UpdateGroupGroupRatioByJSONString(origGroupGroupRatio))
	})

	require.NoError(t, UpdateGroupRatioByJSONString(`{"default":1,"claude":1.3,"free":0}`))
	require.NoError(t, UpdateUserGroupsByJSONString(`{
		"default":{"description":"Default","discount_ratio":1,"topup_ratio":1,"default_pricing_group":"default"},
		"vip":{"description":"VIP","discount_ratio":0.8,"topup_ratio":0.9,"default_pricing_group":"default"},
		"zero_tier":{"description":"Free Tier","discount_ratio":0,"topup_ratio":1,"default_pricing_group":"default"}
	}`))
	require.NoError(t, UpdateGroupGroupRatioByJSONString(`{"vip":{"claude_override":0.9,"claude_free":0}}`))
	require.NoError(t, UpdateGroupRatioByJSONString(`{"default":1,"claude":1.3,"claude_override":1.3,"claude_free":1.3,"free":0}`))

	tests := []struct {
		name             string
		userGroup        string
		pricingGroup     string
		wantEffective    float64
		wantMode         string
		wantHasSpecial   bool
		wantUserDiscount float64
		wantPricingRatio float64
	}{
		{
			name:             "vip 0.8 x claude 1.3 = 1.04 exact decimal",
			userGroup:        "vip",
			pricingGroup:     "claude",
			wantEffective:    1.04,
			wantMode:         GroupRatioModeMultiply,
			wantHasSpecial:   false,
			wantUserDiscount: 0.8,
			wantPricingRatio: 1.3,
		},
		{
			name:             "default 1.0 x claude 1.3 = 1.3",
			userGroup:        "default",
			pricingGroup:     "claude",
			wantEffective:    1.3,
			wantMode:         GroupRatioModeMultiply,
			wantHasSpecial:   false,
			wantUserDiscount: 1,
			wantPricingRatio: 1.3,
		},
		{
			name:             "vip 0.8 x default 1.0 = 0.8",
			userGroup:        "vip",
			pricingGroup:     "default",
			wantEffective:    0.8,
			wantMode:         GroupRatioModeMultiply,
			wantHasSpecial:   false,
			wantUserDiscount: 0.8,
			wantPricingRatio: 1,
		},
		{
			name:             "vip x free pricing group = 0",
			userGroup:        "vip",
			pricingGroup:     "free",
			wantEffective:    0,
			wantMode:         GroupRatioModeMultiply,
			wantHasSpecial:   false,
			wantUserDiscount: 0.8,
			wantPricingRatio: 0,
		},
		{
			name:             "zero discount user group x claude = 0",
			userGroup:        "zero_tier",
			pricingGroup:     "claude",
			wantEffective:    0,
			wantMode:         GroupRatioModeMultiply,
			wantHasSpecial:   false,
			wantUserDiscount: 0,
			wantPricingRatio: 1.3,
		},
		{
			name:             "explicit GroupGroupRatio override wins over multiply",
			userGroup:        "vip",
			pricingGroup:     "claude_override",
			wantEffective:    0.9,
			wantMode:         GroupRatioModeOverride,
			wantHasSpecial:   true,
			wantUserDiscount: 0.8,
			wantPricingRatio: 1.3,
		},
		{
			name:             "explicit zero override wins over multiply",
			userGroup:        "vip",
			pricingGroup:     "claude_free",
			wantEffective:    0,
			wantMode:         GroupRatioModeOverride,
			wantHasSpecial:   true,
			wantUserDiscount: 0.8,
			wantPricingRatio: 1.3,
		},
		{
			name:             "unknown user group falls back to 1.0 discount",
			userGroup:        "unknown_tier",
			pricingGroup:     "claude",
			wantEffective:    1.3,
			wantMode:         GroupRatioModeMultiply,
			wantHasSpecial:   false,
			wantUserDiscount: 1,
			wantPricingRatio: 1.3,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := ResolveGroupRatio(tc.userGroup, tc.pricingGroup)
			assert.Equal(t, tc.wantEffective, got.EffectiveRatio)
			assert.Equal(t, tc.wantMode, got.Mode)
			assert.Equal(t, tc.wantHasSpecial, got.HasSpecialRatio)
			assert.Equal(t, tc.wantUserDiscount, got.UserGroupDiscount)
			assert.Equal(t, tc.wantPricingRatio, got.PricingGroupRatio)

			info := got.ToGroupRatioInfo()
			assert.Equal(t, tc.wantEffective, info.GroupRatio)
			assert.Equal(t, tc.wantMode, info.Mode)
			assert.Equal(t, tc.wantHasSpecial, info.HasSpecialRatio)
		})
	}

	// Verify TopupGroupRatio was synced from user groups.
	assert.Equal(t, 0.9, common.GetTopupGroupRatio("vip"))
	assert.Equal(t, 1.0, common.GetTopupGroupRatio("default"))
}

func TestValidateUserGroupsJSON(t *testing.T) {
	origGroupRatio := GroupRatio2JSONString()
	t.Cleanup(func() {
		require.NoError(t, UpdateGroupRatioByJSONString(origGroupRatio))
	})
	require.NoError(t, UpdateGroupRatioByJSONString(`{"default":1,"claude":1.3}`))

	for _, input := range []string{`{"default":null}`, `{"default":{}}`, `{"default":{"discount_ratio":null}}`} {
		_, err := ValidateUserGroupsJSON(input, true)
		assert.Error(t, err, input)
	}
	_, err := ValidateUserGroupsJSON(`{"default":{"discount_ratio":0}}`, true)
	require.NoError(t, err)
	assert.Error(t, CheckGroupRatio(`{"default":null}`))
	assert.Error(t, CheckGroupGroupRatio(`{"vip":{"default":null}}`))
	assert.Error(t, CheckGroupGroupRatio(`{"vip":null}`))
	assert.NoError(t, CheckGroupGroupRatio(`{"vip":{"default":0}}`))

	tests := []struct {
		name               string
		jsonStr            string
		checkPricingExists bool
		wantErr            bool
	}{
		{
			name:               "valid config",
			jsonStr:            `{"default":{"discount_ratio":1,"topup_ratio":1,"default_pricing_group":"default"},"vip":{"discount_ratio":0.8,"topup_ratio":0.9,"default_pricing_group":"claude","extra_pricing_groups":["claude"]}}`,
			checkPricingExists: true,
			wantErr:            false,
		},
		{
			name:               "missing default user group",
			jsonStr:            `{"vip":{"discount_ratio":0.8,"topup_ratio":1,"default_pricing_group":"default"}}`,
			checkPricingExists: true,
			wantErr:            true,
		},
		{
			name:               "reserved name auto",
			jsonStr:            `{"default":{"discount_ratio":1,"topup_ratio":1},"auto":{"discount_ratio":1,"topup_ratio":1}}`,
			checkPricingExists: true,
			wantErr:            true,
		},
		{
			name:               "negative discount_ratio",
			jsonStr:            `{"default":{"discount_ratio":-0.1,"topup_ratio":1}}`,
			checkPricingExists: true,
			wantErr:            true,
		},
		{
			name:               "excessive discount_ratio",
			jsonStr:            `{"default":{"discount_ratio":1001,"topup_ratio":1}}`,
			checkPricingExists: true,
			wantErr:            true,
		},
		{
			name:               "negative topup_ratio",
			jsonStr:            `{"default":{"discount_ratio":1,"topup_ratio":-1}}`,
			checkPricingExists: true,
			wantErr:            true,
		},
		{
			name:               "unknown default_pricing_group rejected when checked",
			jsonStr:            `{"default":{"discount_ratio":1,"topup_ratio":1,"default_pricing_group":"missing_group"}}`,
			checkPricingExists: true,
			wantErr:            true,
		},
		{
			name:               "overlap between extra and excluded pricing groups",
			jsonStr:            `{"default":{"discount_ratio":1,"topup_ratio":1,"default_pricing_group":"default","extra_pricing_groups":["claude"],"excluded_pricing_groups":["claude"]}}`,
			checkPricingExists: true,
			wantErr:            true,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			_, err := ValidateUserGroupsJSON(tc.jsonStr, tc.checkPricingExists)
			if tc.wantErr {
				assert.Error(t, err)
			} else {
				assert.NoError(t, err)
			}
		})
	}
}

func TestGroupAccessRulesValidationAndEvaluation(t *testing.T) {
	origRules := GroupAccessRules2JSONString()
	t.Cleanup(func() {
		require.NoError(t, UpdateGroupAccessRulesByJSONString(origRules))
	})

	// Missing exempt_admin defaults to true; missing balance_operator defaults to gt.
	rules, err := ValidateGroupAccessRulesJSON(`{
		"claude":{"enabled":true,"min_balance":10},
		"pro":{"enabled":true,"match_mode":"ANY","min_balance":20,"balance_operator":"gte","min_used_quota":5,"min_topup_amount":10,"min_request_count":3,"min_aff_count":1,"exempt_admin":false},
		"empty_disabled":{"enabled":false}
	}`)
	require.NoError(t, err)
	assert.NotContains(t, rules, "empty_disabled")
	require.Contains(t, rules, "claude")
	assert.True(t, rules["claude"].ExemptAdmin)
	assert.Equal(t, BalanceCompareGt, rules["claude"].BalanceOperator)
	assert.Equal(t, "all", rules["claude"].MatchMode)
	require.Contains(t, rules, "pro")
	assert.False(t, rules["pro"].ExemptAdmin)
	assert.Equal(t, BalanceCompareGte, rules["pro"].BalanceOperator)
	assert.Equal(t, "any", rules["pro"].MatchMode)

	require.NoError(t, UpdateGroupAccessRulesFromMap(rules))
	assert.True(t, HasActiveGroupAccessRules())
	assert.True(t, NeedsAccountStatsForGroupAccess())
	assert.True(t, NeedsTopupAmountForGroupAccess())

	// Pure balance rule does not require stats or topup queries.
	require.NoError(t, UpdateGroupAccessRulesByJSONString(`{"claude":{"enabled":true,"min_balance":10}}`))
	assert.True(t, HasActiveGroupAccessRules())
	assert.False(t, NeedsAccountStatsForGroupAccess())
	assert.False(t, NeedsTopupAmountForGroupAccess())

	// Validation errors.
	for _, invalid := range []string{
		`null`,
		`{"a":null}`,
		`{"a":{"enabled":true,"min_balance":1,"min_used_quota":null}}`,
		`{"a":{"enabled":true,"min_balance":1.00000000000000001}}`,
		`{"a":{"enabled":true,"min_balance":1e-999,"min_request_count":2}}`,
		`{"a":{"enabled":true,"min_balance":1,"min_balnce":2}}`,
		`{"a":{"enabled":false}," a ":{"enabled":false}}`,
		`{"auto":{"enabled":true,"min_balance":10}}`,
		`{"all":{"enabled":true,"min_balance":10}}`,
		`{"claude":{"enabled":true}}`,
		`{"claude":{"enabled":true,"min_balance":-1}}`,
		`{"claude":{"enabled":true,"min_balance":10,"balance_operator":"lt"}}`,
		`{"claude":{"enabled":true,"min_balance":10,"match_mode":"one"}}`,
		`{"claude":{"enabled":true,"min_request_count":1000000001}}`,
	} {
		_, err := ValidateGroupAccessRulesJSON(invalid)
		assert.Error(t, err, invalid)
	}

	rule := GroupAccessRule{Enabled: true, MinBalance: 0.07}
	metrics := GroupAccessMetrics{QuotaPerUnit: 100, BalanceQuota: 7}
	assert.False(t, EvaluateGroupAccess(rule, true, metrics).Allowed)
	rule.BalanceOperator = BalanceCompareGte
	assert.True(t, EvaluateGroupAccess(rule, true, metrics).Allowed)
	rule.MinRequestCount = 2
	res := EvaluateGroupAccess(rule, true, metrics)
	require.Len(t, res.UnmetConditions, 1)
	assert.Equal(t, GroupAccessMetricRequestCount, res.UnmetConditions[0].Metric)
	metrics.QuotaPerUnit = 10_000_000
	res = EvaluateGroupAccess(rule, true, metrics)
	require.Len(t, res.UnmetConditions, 2)
	assert.Equal(t, 0.0000007, res.UnmetConditions[0].Current)

	// Evaluation boundary checks (QuotaPerUnit = 500000 => $10 = 5,000,000 quota).
	claudeRule := rules["claude"] // gt $10, exempt_admin=true
	proRule := rules["pro"]       // any, gte $20 OR used>=5 OR topup>=10 OR req>=3 OR aff>=1, exempt_admin=false

	evalCases := []struct {
		name        string
		rule        GroupAccessRule
		metrics     GroupAccessMetrics
		wantAllowed bool
		wantExempt  bool
		wantUnmet   int
	}{
		{
			name:        "strict gt blocks exact boundary 10.00",
			rule:        claudeRule,
			metrics:     GroupAccessMetrics{UserRole: common.RoleCommonUser, BalanceQuota: 5_000_000, QuotaPerUnit: 500000},
			wantAllowed: false,
			wantUnmet:   1,
		},
		{
			name:        "strict gt allows 10.000002",
			rule:        claudeRule,
			metrics:     GroupAccessMetrics{UserRole: common.RoleCommonUser, BalanceQuota: 5_000_001, QuotaPerUnit: 500000},
			wantAllowed: true,
		},
		{
			name:        "exempt admin passes with zero balance",
			rule:        claudeRule,
			metrics:     GroupAccessMetrics{UserRole: common.RoleAdminUser, BalanceQuota: 0, QuotaPerUnit: 500000},
			wantAllowed: true,
			wantExempt:  true,
		},
		{
			name:        "non-exempt admin blocked when all any-conditions fail",
			rule:        proRule,
			metrics:     GroupAccessMetrics{UserRole: common.RoleAdminUser, BalanceQuota: 9_999_999, QuotaPerUnit: 500000},
			wantAllowed: false,
			wantUnmet:   5,
		},
		{
			name:        "gte allows exact boundary 20.00 in any mode",
			rule:        proRule,
			metrics:     GroupAccessMetrics{UserRole: common.RoleCommonUser, BalanceQuota: 10_000_000, QuotaPerUnit: 500000},
			wantAllowed: true,
		},
		{
			name:        "any mode passes via request count alone",
			rule:        proRule,
			metrics:     GroupAccessMetrics{UserRole: common.RoleCommonUser, BalanceQuota: 0, RequestCount: 3, QuotaPerUnit: 500000},
			wantAllowed: true,
		},
	}

	for _, tc := range evalCases {
		t.Run(tc.name, func(t *testing.T) {
			res := EvaluateGroupAccess(tc.rule, true, tc.metrics)
			assert.Equal(t, tc.wantAllowed, res.Allowed)
			assert.Equal(t, tc.wantExempt, res.Exempt)
			assert.Len(t, res.UnmetConditions, tc.wantUnmet)
		})
	}
}
