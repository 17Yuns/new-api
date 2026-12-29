package service

import (
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
)

func GetUserUsableGroups(userGroup string) map[string]string {
	usable, _ := GetUserPricingGroups(userGroup)
	return usable
}

// GetUserPricingGroups applies visibility rules once. Groups without a price
// retain their display ratios but cannot grant access to models or routes.
func GetUserPricingGroups(userGroup string) (groups map[string]string, displayOnly []string) {
	groups = setting.GetUserUsableGroupsCopy()
	if userGroup != "" {
		// Retain the legacy same-name pool only if it is still priced.
		if _, exists := groups[userGroup]; !exists && ratio_setting.ContainsGroupRatio(userGroup) {
			groups[userGroup] = "User group"
		}
		cfg, _ := ratio_setting.GetUserGroupConfig(userGroup)
		for _, name := range append(cfg.ExtraPricingGroups, cfg.DefaultPricingGroup) {
			if _, exists := groups[name]; !exists && name != "" {
				groups[name] = setting.GetUsableGroupDescription(name)
			}
		}

		// Apply removals last, independent of the order of the rule map.
		rules, _ := ratio_setting.GetGroupRatioSetting().GroupSpecialUsableGroup.Get(userGroup)
		excluded := cfg.ExcludedPricingGroups
		for key, desc := range rules {
			if name, remove := strings.CutPrefix(key, "-:"); remove {
				excluded = append(excluded, name)
				continue
			}
			groups[strings.TrimPrefix(key, "+:")] = desc
		}
		for _, name := range excluded {
			delete(groups, name)
		}
	}
	for name := range groups {
		if name != "auto" && !ratio_setting.ContainsGroupRatio(name) {
			displayOnly = append(displayOnly, name)
			delete(groups, name)
		}
	}
	return groups, displayOnly
}

// ResolveDefaultPricingGroup returns the pricing group to route a request to
// when a token or caller does not specify an explicit pricing group.
func ResolveDefaultPricingGroup(userGroup string) (string, bool) {
	usable := GetUserUsableGroups(userGroup)
	isUsablePricingGroup := func(name string) bool {
		if name == "" || name == "auto" {
			return false
		}
		_, ok := usable[name]
		return ok && ratio_setting.ContainsGroupRatio(name)
	}

	if cfg, ok := ratio_setting.GetUserGroupConfig(userGroup); ok {
		if isUsablePricingGroup(cfg.DefaultPricingGroup) {
			return cfg.DefaultPricingGroup, true
		}
	}
	if isUsablePricingGroup(userGroup) {
		return userGroup, true
	}
	if isUsablePricingGroup("default") {
		return "default", true
	}

	candidates := make([]string, 0, len(usable))
	for name := range usable {
		if isUsablePricingGroup(name) {
			candidates = append(candidates, name)
		}
	}
	if len(candidates) == 0 {
		return "", false
	}
	slices.Sort(candidates)
	return candidates[0], true
}

func GroupInUserUsableGroups(userGroup, groupName string) bool {
	_, ok := GetUserUsableGroups(userGroup)[groupName]
	return ok
}

func IsUserSelectableGroup(userGroup, groupName string) bool {
	if groupName == "" || groupName == "auto" {
		return false
	}
	return GroupInUserUsableGroups(userGroup, groupName) && ratio_setting.ContainsGroupRatio(groupName)
}

// GetUserAutoGroup 根据用户分组获取自动分组设置
func GetUserAutoGroup(userGroup string) []string {
	autoGroups := make([]string, 0)
	seen := make(map[string]struct{})
	for _, group := range setting.GetAutoGroups() {
		if !IsUserSelectableGroup(userGroup, group) {
			continue
		}
		if _, ok := seen[group]; ok {
			continue
		}
		seen[group] = struct{}{}
		autoGroups = append(autoGroups, group)
	}
	return autoGroups
}

// FilterUserTokenAutoGroups applies current permissions before the current
// per-token limit. It intentionally does not fall back to the global Auto list.
func FilterUserTokenAutoGroups(userGroup string, groups []string) []string {
	maxCount := setting.GetMaxTokenAutoGroups()
	filtered := make([]string, 0, min(len(groups), maxCount))
	seen := make(map[string]struct{})
	for _, group := range groups {
		if !IsUserSelectableGroup(userGroup, group) {
			continue
		}
		if _, ok := seen[group]; ok {
			continue
		}
		seen[group] = struct{}{}
		filtered = append(filtered, group)
		if len(filtered) == maxCount {
			break
		}
	}
	return filtered
}

// GetRequestAutoGroups resolves the ordered Auto groups for the current token,
// automatically skipping pricing groups whose dynamic access rules are unmet.
// The absence of the context value means that the token inherits the complete
// global Auto list; a present (even empty) value is an explicit token snapshot.
func GetRequestAutoGroups(c *gin.Context, userGroup string) []string {
	unlocked, _, _ := GetRequestAutoGroupsWithLocked(c, userGroup)
	return unlocked
}

// GetRequestAutoGroupsWithLocked splits the request's candidate Auto groups
// into currently unlocked groups and groups temporarily locked by access rules.
func GetRequestAutoGroupsWithLocked(
	c *gin.Context,
	userGroup string,
) (unlocked []string, lockedOrder []string, lockedMap map[string]ratio_setting.GroupAccessEvalResult) {
	var candidates []string
	value, ok := common.GetContextKey(c, constant.ContextKeyTokenAutoGroups)
	if !ok {
		candidates = GetUserAutoGroup(userGroup)
	} else {
		groups, ok := value.([]string)
		if !ok {
			return []string{}, nil, nil
		}
		candidates = FilterUserTokenAutoGroups(userGroup, groups)
	}
	if len(candidates) == 0 || !ratio_setting.HasActiveGroupAccessRules() {
		return candidates, nil, nil
	}
	accessMap, err := EvaluatePricingGroupsAccessFromContext(c, candidates)
	if err != nil {
		// Fail closed on rule evaluation error only when a group actually has
		// an active rule; groups without rules remain usable.
		allRules := ratio_setting.GetGroupAccessRulesCopy()
		unlocked = make([]string, 0, len(candidates))
		for _, g := range candidates {
			if rule, exists := allRules[g]; exists && rule.Enabled {
				continue
			}
			unlocked = append(unlocked, g)
		}
		return unlocked, nil, nil
	}
	if len(accessMap) == 0 {
		return candidates, nil, nil
	}
	unlocked = make([]string, 0, len(candidates))
	for _, g := range candidates {
		if eval, hasRule := accessMap[g]; hasRule && !eval.Allowed {
			if lockedMap == nil {
				lockedMap = make(map[string]ratio_setting.GroupAccessEvalResult)
			}
			lockedOrder = append(lockedOrder, g)
			lockedMap[g] = eval
			continue
		}
		unlocked = append(unlocked, g)
	}
	return unlocked, lockedOrder, lockedMap
}

// GetGroupsEnabledModels 按 groups 顺序获取各分组启用的模型并去重
func GetGroupsEnabledModels(groups []string) []string {
	seen := make(map[string]struct{})
	models := make([]string, 0)
	for _, group := range groups {
		for _, modelName := range model.GetGroupEnabledModels(group) {
			if _, ok := seen[modelName]; !ok {
				seen[modelName] = struct{}{}
				models = append(models, modelName)
			}
		}
	}
	return models
}

// GetUserGroupRatio 获取用户在某个定价分组下的最终生效倍率
// userGroup 用户分组
// group 定价分组
func GetUserGroupRatio(userGroup, group string) float64 {
	return ratio_setting.ResolveGroupRatio(userGroup, group).EffectiveRatio
}
