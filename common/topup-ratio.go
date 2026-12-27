package common

import (
	"fmt"
	"math"
	"strings"
	"sync"
)

var topupGroupRatio = map[string]float64{
	"default": 1,
	"vip":     1,
	"svip":    1,
}
var topupGroupRatioMutex sync.RWMutex

func TopupGroupRatio2JSONString() string {
	topupGroupRatioMutex.RLock()
	defer topupGroupRatioMutex.RUnlock()
	jsonBytes, err := Marshal(topupGroupRatio)
	if err != nil {
		SysError(LogText("error marshalling topup group ratio: %s", err.Error()))
	}
	return string(jsonBytes)
}

func CheckTopupGroupRatio(jsonStr string) error {
	parsed := make(map[string]float64)
	if err := UnmarshalJsonStr(jsonStr, &parsed); err != nil {
		return err
	}
	if parsed == nil {
		return fmt.Errorf("topup group ratios must be a JSON object")
	}
	for name, ratio := range parsed {
		if strings.TrimSpace(name) == "" {
			return fmt.Errorf("topup group name cannot be empty")
		}
		if math.IsNaN(ratio) || math.IsInf(ratio, 0) || ratio <= 0 || ratio > 1000 {
			return fmt.Errorf("topup group ratio must be between 0 and 1000: %s", name)
		}
	}
	return nil
}

func UpdateTopupGroupRatioByJSONString(jsonStr string) error {
	parsed := make(map[string]float64)
	if err := UnmarshalJsonStr(jsonStr, &parsed); err != nil {
		return err
	}
	topupGroupRatioMutex.Lock()
	defer topupGroupRatioMutex.Unlock()
	topupGroupRatio = parsed
	return nil
}

func UpdateTopupGroupRatioFromMap(ratios map[string]float64) {
	topupGroupRatioMutex.Lock()
	defer topupGroupRatioMutex.Unlock()
	next := make(map[string]float64, len(ratios))
	for name, ratio := range ratios {
		if strings.TrimSpace(name) == "" || math.IsNaN(ratio) || math.IsInf(ratio, 0) || ratio <= 0 {
			continue
		}
		next[name] = ratio
	}
	if len(next) == 0 {
		next["default"] = 1
	}
	topupGroupRatio = next
}

func GetTopupGroupRatioCopy() map[string]float64 {
	topupGroupRatioMutex.RLock()
	defer topupGroupRatioMutex.RUnlock()
	copied := make(map[string]float64, len(topupGroupRatio))
	for k, v := range topupGroupRatio {
		copied[k] = v
	}
	return copied
}

func GetTopupGroupRatio(name string) float64 {
	topupGroupRatioMutex.RLock()
	defer topupGroupRatioMutex.RUnlock()
	ratio, ok := topupGroupRatio[name]
	if !ok {
		SysError(LogText("topup group ratio not found: %s", name))
		return 1
	}
	return ratio
}
