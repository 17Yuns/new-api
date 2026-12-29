package controller

import (
	"net/http"
	"slices"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"

	"github.com/gin-gonic/gin"
)

type AdminUserGroupItem struct {
	Name                  string                              `json:"name"`
	Description           string                              `json:"description"`
	DiscountRatio         float64                             `json:"discount_ratio"`
	TopupRatio            float64                             `json:"topup_ratio"`
	DefaultPricingGroup   string                              `json:"default_pricing_group"`
	ExtraPricingGroups    []string                            `json:"extra_pricing_groups,omitempty"`
	ExcludedPricingGroups []string                            `json:"excluded_pricing_groups,omitempty"`
	Badge                 *ratio_setting.UserGroupBadge       `json:"badge,omitempty"`
	AutoPromote           *ratio_setting.UserGroupAutoPromote `json:"auto_promote,omitempty"`
}

func GetGroups(c *gin.Context) {
	raw := ratio_setting.GetGroupRatioCopy()
	groupNames := make([]string, 0, len(raw))
	for groupName := range raw {
		groupNames = append(groupNames, groupName)
	}
	slices.Sort(groupNames)
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    groupNames,
	})
}

func GetAdminUserGroups(c *gin.Context) {
	groupsMap := ratio_setting.GetUserGroupsCopy()
	names := make([]string, 0, len(groupsMap))
	for name := range groupsMap {
		names = append(names, name)
	}
	slices.SortFunc(names, func(a, b string) int {
		if a == "default" && b != "default" {
			return -1
		}
		if b == "default" && a != "default" {
			return 1
		}
		if a < b {
			return -1
		}
		if a > b {
			return 1
		}
		return 0
	})

	items := make([]AdminUserGroupItem, 0, len(names))
	for _, name := range names {
		cfg := groupsMap[name]
		items = append(items, AdminUserGroupItem{
			Name:                  name,
			Description:           cfg.Description,
			DiscountRatio:         cfg.DiscountRatio,
			TopupRatio:            cfg.TopupRatio,
			DefaultPricingGroup:   cfg.DefaultPricingGroup,
			ExtraPricingGroups:    cfg.ExtraPricingGroups,
			ExcludedPricingGroups: cfg.ExcludedPricingGroups,
			Badge:                 cfg.Badge,
			AutoPromote:           cfg.AutoPromote,
		})
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    items,
	})
}

func EvaluateUserGroupAutoPromote(c *gin.Context) {
	checked, promoted, err := model.EvaluateAllUsersAutoPromotion()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	result := map[string]any{"checked": checked, "promoted": promoted}
	recordManageAudit(c, "user_group.evaluate_auto_promote", result)
	common.ApiSuccess(c, result)
}

func GetSelfGroupPromotion(c *gin.Context) {
	userId := c.GetInt("id")
	status, err := model.GetUserGroupPromotionStatus(userId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, status)
}

func GetUserGroups(c *gin.Context) {
	usableGroups := make(map[string]map[string]any)
	userGroup := ""
	// /api/user/groups is public, so anonymous requests have no user id and use the public groups
	if userId := c.GetInt("id"); userId > 0 {
		var err error
		userGroup, err = model.GetUserGroup(userId, false)
		if err != nil {
			common.ApiErrorT(c, "Unable to load groups")
			return
		}
	}
	userUsableGroups := service.GetUserUsableGroups(userGroup)
	groupIcons := setting.GetGroupIconsCopy()
	groupRatios := ratio_setting.GetGroupRatioCopy()
	visiblePricingGroups := make([]string, 0, len(groupRatios))
	for groupName := range groupRatios {
		if _, ok := userUsableGroups[groupName]; ok {
			visiblePricingGroups = append(visiblePricingGroups, groupName)
		}
	}
	accessMap, accessErr := service.EvaluatePricingGroupsAccessFromContext(c, visiblePricingGroups)
	if accessErr != nil {
		common.SysError(common.LogText("failed to evaluate group access rules in GetUserGroups: %v", accessErr))
		common.ApiErrorT(c, "Unable to load groups")
		return
	}
	for _, groupName := range visiblePricingGroups {
		desc := userUsableGroups[groupName]
		resolved := ratio_setting.ResolveGroupRatio(userGroup, groupName)
		entry := map[string]any{
			"ratio":               resolved.EffectiveRatio,
			"base_ratio":          resolved.PricingGroupRatio,
			"user_discount_ratio": resolved.UserGroupDiscount,
			"is_override":         resolved.HasSpecialRatio,
			"ratio_mode":          resolved.Mode,
			"desc":                desc,
		}
		if icon := groupIcons[groupName]; icon != "" {
			entry["icon"] = icon
		}
		if eval, hasRule := accessMap[groupName]; hasRule && eval.Rule != nil {
			entry["locked"] = !eval.Allowed
			entry["access_rule"] = eval.Rule
			entry["access_status"] = eval
		}
		usableGroups[groupName] = entry
	}
	if _, ok := userUsableGroups["auto"]; ok {
		entry := map[string]any{
			"ratio": "auto",
			"desc":  setting.GetUsableGroupDescription("auto"),
		}
		if icon := groupIcons["auto"]; icon != "" {
			entry["icon"] = icon
		}
		auto := service.GetUserAutoGroup(userGroup)
		if !slices.ContainsFunc(auto, func(name string) bool {
			eval, found := accessMap[name]
			return !found || eval.Allowed
		}) {
			entry["locked"] = true
		}
		usableGroups["auto"] = entry
	}
	defaultGroup, _ := service.ResolveDefaultPricingGroup(userGroup)
	c.JSON(http.StatusOK, gin.H{
		"default_group": defaultGroup,
		"success":       true,
		"message":       "",
		"data":          usableGroups,
	})
}
