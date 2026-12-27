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
	groupsCopy := setting.GetUserUsableGroupsCopy()
	if userGroup != "" {
		removedBySpecial := make(map[string]struct{})
		if specialSettings, ok := ratio_setting.GetGroupRatioSetting().GroupSpecialUsableGroup.Get(userGroup); ok {
			// 处理兼容层特殊可用分组
			for specialGroup, desc := range specialSettings {
				if after, ok := strings.CutPrefix(specialGroup, "-:"); ok {
					delete(groupsCopy, after)
					removedBySpecial[after] = struct{}{}
				} else if after, ok := strings.CutPrefix(specialGroup, "+:"); ok {
					groupsCopy[after] = desc
					delete(removedBySpecial, after)
				} else {
					groupsCopy[specialGroup] = desc
					delete(removedBySpecial, specialGroup)
				}
			}
		}

		userGroupCfg, hasUserGroupCfg := ratio_setting.GetUserGroupConfig(userGroup)
		if hasUserGroupCfg {
			for _, extra := range userGroupCfg.ExtraPricingGroups {
				if _, exists := groupsCopy[extra]; !exists {
					groupsCopy[extra] = setting.GetUsableGroupDescription(extra)
				}
			}
			for _, excluded := range userGroupCfg.ExcludedPricingGroups {
				delete(groupsCopy, excluded)
			}
			if userGroupCfg.DefaultPricingGroup != "" &&
				ratio_setting.ContainsGroupRatio(userGroupCfg.DefaultPricingGroup) &&
				!slices.Contains(userGroupCfg.ExcludedPricingGroups, userGroupCfg.DefaultPricingGroup) {
				if _, removed := removedBySpecial[userGroupCfg.DefaultPricingGroup]; !removed {
					if _, exists := groupsCopy[userGroupCfg.DefaultPricingGroup]; !exists {
						groupsCopy[userGroupCfg.DefaultPricingGroup] = setting.GetUsableGroupDescription(userGroupCfg.DefaultPricingGroup)
					}
				}
			}
		}

		// 兼容旧配置：仅当同名分组本身是真实存在的定价分组且未被显式排除时，才默认允许使用。
		if ratio_setting.ContainsGroupRatio(userGroup) {
			excluded := hasUserGroupCfg && slices.Contains(userGroupCfg.ExcludedPricingGroups, userGroup)
			_, removed := removedBySpecial[userGroup]
			if !excluded && !removed {
				if _, ok := groupsCopy[userGroup]; !ok {
					groupsCopy[userGroup] = "User group"
				}
			}
		}
	}
	return groupsCopy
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

// GetRequestAutoGroups resolves the ordered Auto groups for the current token.
// The absence of the context value means that the token inherits the complete
// global Auto list; a present (even empty) value is an explicit token snapshot.
func GetRequestAutoGroups(c *gin.Context, userGroup string) []string {
	value, ok := common.GetContextKey(c, constant.ContextKeyTokenAutoGroups)
	if !ok {
		return GetUserAutoGroup(userGroup)
	}
	groups, ok := value.([]string)
	if !ok {
		return []string{}
	}
	return FilterUserTokenAutoGroups(userGroup, groups)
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
