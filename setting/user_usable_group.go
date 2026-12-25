package setting

import (
	"maps"
	"strings"
	"sync"

	"github.com/QuantumNous/new-api/common"
)

// The default descriptions are English source keys that the web console
// translates; descriptions an administrator saves are shown as written.
var userUsableGroups = map[string]string{
	"default": "Default group",
	"vip":     "VIP group",
}
var userUsableGroupsMutex sync.RWMutex

var groupIcons = map[string]string{}
var groupIconsMutex sync.RWMutex

func GetUserUsableGroupsCopy() map[string]string {
	userUsableGroupsMutex.RLock()
	defer userUsableGroupsMutex.RUnlock()

	copyUserUsableGroups := make(map[string]string)
	maps.Copy(copyUserUsableGroups, userUsableGroups)
	return copyUserUsableGroups
}

func UserUsableGroups2JSONString() string {
	userUsableGroupsMutex.RLock()
	defer userUsableGroupsMutex.RUnlock()

	jsonBytes, err := common.Marshal(userUsableGroups)
	if err != nil {
		common.SysLog(common.LogText("error marshalling user groups: %s", err.Error()))
	}
	return string(jsonBytes)
}

func UpdateUserUsableGroupsByJSONString(jsonStr string) error {
	userUsableGroupsMutex.Lock()
	defer userUsableGroupsMutex.Unlock()

	userUsableGroups = make(map[string]string)
	return common.Unmarshal([]byte(jsonStr), &userUsableGroups)
}

func GetUsableGroupDescription(groupName string) string {
	userUsableGroupsMutex.RLock()
	defer userUsableGroupsMutex.RUnlock()

	if desc, ok := userUsableGroups[groupName]; ok {
		return desc
	}
	return groupName
}

func GetGroupIconsCopy() map[string]string {
	groupIconsMutex.RLock()
	defer groupIconsMutex.RUnlock()

	copyGroupIcons := make(map[string]string, len(groupIcons))
	maps.Copy(copyGroupIcons, groupIcons)
	return copyGroupIcons
}

func GroupIcons2JSONString() string {
	groupIconsMutex.RLock()
	defer groupIconsMutex.RUnlock()

	jsonBytes, err := common.Marshal(groupIcons)
	if err != nil {
		common.SysLog(common.LogText("error marshalling group icons: %s", err.Error()))
		return "{}"
	}
	return string(jsonBytes)
}

func UpdateGroupIconsByJSONString(jsonStr string) error {
	trimmed := strings.TrimSpace(jsonStr)
	parsed := make(map[string]string)
	if trimmed != "" {
		if err := common.Unmarshal([]byte(trimmed), &parsed); err != nil {
			return err
		}
	}

	normalized := make(map[string]string, len(parsed))
	for groupName, icon := range parsed {
		k := strings.TrimSpace(groupName)
		v := strings.TrimSpace(icon)
		if k == "" || v == "" {
			continue
		}
		normalized[k] = v
	}

	groupIconsMutex.Lock()
	defer groupIconsMutex.Unlock()
	groupIcons = normalized
	return nil
}

func GetGroupIcon(groupName string) string {
	groupIconsMutex.RLock()
	defer groupIconsMutex.RUnlock()

	return groupIcons[groupName]
}
