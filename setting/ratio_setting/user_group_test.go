package ratio_setting

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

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
