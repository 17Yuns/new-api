package controller

import (
	"net/http"
	"slices"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"

	"github.com/gin-gonic/gin"
)

type AdminUserGroupItem struct {
	Name                  string   `json:"name"`
	Description           string   `json:"description"`
	DiscountRatio         float64  `json:"discount_ratio"`
	TopupRatio            float64  `json:"topup_ratio"`
	DefaultPricingGroup   string   `json:"default_pricing_group"`
	ExtraPricingGroups    []string `json:"extra_pricing_groups,omitempty"`
	ExcludedPricingGroups []string `json:"excluded_pricing_groups,omitempty"`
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
		})
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    items,
	})
}

func GetUserGroups(c *gin.Context) {
	usableGroups := make(map[string]map[string]any)
	userGroup := ""
	// /api/user/groups is public, so anonymous requests have no user id and use the public groups
	if userId := c.GetInt("id"); userId > 0 {
		userGroup, _ = model.GetUserGroup(userId, false)
	}
	userUsableGroups := service.GetUserUsableGroups(userGroup)
	groupIcons := setting.GetGroupIconsCopy()
	for groupName := range ratio_setting.GetGroupRatioCopy() {
		// UserUsableGroups contains the pricing groups that the user can use
		if desc, ok := userUsableGroups[groupName]; ok {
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
			usableGroups[groupName] = entry
		}
	}
	if _, ok := userUsableGroups["auto"]; ok {
		entry := map[string]any{
			"ratio": "auto",
			"desc":  setting.GetUsableGroupDescription("auto"),
		}
		if icon := groupIcons["auto"]; icon != "" {
			entry["icon"] = icon
		}
		usableGroups["auto"] = entry
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    usableGroups,
	})
}
