package ratio_setting

import (
	"errors"
	"fmt"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
	"github.com/QuantumNous/new-api/types"
)

var defaultGroupRatio = map[string]float64{
	"default": 1,
}

var groupRatioMap = types.NewRWMap[string, float64]()

var defaultGroupGroupRatio = map[string]map[string]float64{}

var groupGroupRatioMap = types.NewRWMap[string, map[string]float64]()

var defaultGroupSpecialUsableGroup = map[string]map[string]string{}

type GroupRatioSetting struct {
	GroupRatio              *types.RWMap[string, float64]            `json:"group_ratio"`
	GroupGroupRatio         *types.RWMap[string, map[string]float64] `json:"group_group_ratio"`
	GroupSpecialUsableGroup *types.RWMap[string, map[string]string]  `json:"group_special_usable_group"`
	GroupAccessRules        *types.RWMap[string, GroupAccessRule]    `json:"group_access_rules"`
}

var groupRatioSetting GroupRatioSetting

func init() {
	groupSpecialUsableGroup := types.NewRWMap[string, map[string]string]()
	groupSpecialUsableGroup.AddAll(defaultGroupSpecialUsableGroup)

	groupRatioMap.AddAll(defaultGroupRatio)
	groupGroupRatioMap.AddAll(defaultGroupGroupRatio)

	groupRatioSetting = GroupRatioSetting{
		GroupSpecialUsableGroup: groupSpecialUsableGroup,
		GroupRatio:              groupRatioMap,
		GroupGroupRatio:         groupGroupRatioMap,
		GroupAccessRules:        groupAccessRulesMap,
	}

	config.GlobalConfig.Register("group_ratio_setting", &groupRatioSetting)
}

func GetGroupRatioSetting() *GroupRatioSetting {
	if groupRatioSetting.GroupSpecialUsableGroup == nil {
		groupRatioSetting.GroupSpecialUsableGroup = types.NewRWMap[string, map[string]string]()
		groupRatioSetting.GroupSpecialUsableGroup.AddAll(defaultGroupSpecialUsableGroup)
	}
	return &groupRatioSetting
}

func GetGroupRatioCopy() map[string]float64 {
	return groupRatioMap.ReadAll()
}

func ContainsGroupRatio(name string) bool {
	_, ok := groupRatioMap.Get(name)
	return ok
}

func GroupRatio2JSONString() string {
	return groupRatioMap.MarshalJSONString()
}

func UpdateGroupRatioByJSONString(jsonStr string) error {
	if err := CheckGroupRatio(jsonStr); err != nil {
		return err
	}
	return types.LoadFromJsonString(groupRatioMap, jsonStr)
}

func GetGroupRatio(name string) float64 {
	ratio, ok := groupRatioMap.Get(name)
	if !ok {
		common.SysLog(common.LogText("group ratio not found: %s", name))
		return 1
	}
	return ratio
}

func GetGroupGroupRatio(userGroup, usingGroup string) (float64, bool) {
	gp, ok := groupGroupRatioMap.Get(userGroup)
	if !ok {
		return -1, false
	}
	ratio, ok := gp[usingGroup]
	if !ok {
		return -1, false
	}
	return ratio, true
}

func GroupGroupRatio2JSONString() string {
	return groupGroupRatioMap.MarshalJSONString()
}

func UpdateGroupGroupRatioByJSONString(jsonStr string) error {
	if err := CheckGroupGroupRatio(jsonStr); err != nil {
		return err
	}
	return types.LoadFromJsonString(groupGroupRatioMap, jsonStr)
}

func CheckGroupRatio(jsonStr string) error {
	var checkGroupRatio map[string]*float64
	if err := common.UnmarshalJsonStr(jsonStr, &checkGroupRatio); err != nil {
		return err
	}
	if checkGroupRatio == nil {
		return errors.New("pricing groups must be a JSON object")
	}
	for name, ratio := range checkGroupRatio {
		trimmed := strings.TrimSpace(name)
		if trimmed == "" {
			return errors.New("pricing group name cannot be empty")
		}
		if ratio == nil || !isValidNonNegativeRatio(*ratio) {
			return fmt.Errorf("group ratio must be between 0 and %g: %s", MaxGroupRatioValue, name)
		}
	}
	return nil
}

func CheckGroupGroupRatio(jsonStr string) error {
	var nested map[string]map[string]*float64
	if err := common.UnmarshalJsonStr(jsonStr, &nested); err != nil {
		return err
	}
	if nested == nil {
		return errors.New("group override rules must be a JSON object")
	}
	for userGroup, targets := range nested {
		if targets == nil {
			return fmt.Errorf("override rules for %s must be a JSON object", userGroup)
		}
		if strings.TrimSpace(userGroup) == "" {
			return errors.New("user group name cannot be empty in group override rules")
		}
		for pricingGroup, ratio := range targets {
			if strings.TrimSpace(pricingGroup) == "" {
				return fmt.Errorf("pricing group name cannot be empty for user group %s", userGroup)
			}
			if ratio == nil || !isValidNonNegativeRatio(*ratio) {
				return fmt.Errorf("override ratio must be between 0 and %g: %s -> %s", MaxGroupRatioValue, userGroup, pricingGroup)
			}
		}
	}
	return nil
}
