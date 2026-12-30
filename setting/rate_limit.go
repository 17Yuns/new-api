package setting

import (
	"errors"
	"math"
	"strings"
	"sync"

	"github.com/QuantumNous/new-api/common"
)

// maxRateLimitDurationSeconds is the largest window the count cap is computed
// against (24h). Token-bucket capacity is count*duration; this keeps that
// product inside int64 when the window is at most a day.
const maxRateLimitDurationSeconds = 24 * 60 * 60

// maxModelRequestRateLimitCount is math.MaxInt64 / maxRateLimitDurationSeconds.
// It is the largest count that cannot overflow int64(count)*duration for a
// window of at most 24 hours.
const maxModelRequestRateLimitCount int64 = math.MaxInt64 / maxRateLimitDurationSeconds

var ModelRequestRateLimitEnabled = false
var ModelRequestRateLimitDurationMinutes = 1
var ModelRequestRateLimitCount = 0
var ModelRequestRateLimitSuccessCount = 1000
var ModelRequestRateLimitGroup = map[string][2]int{}
var ModelRequestRateLimitMutex sync.RWMutex

func ModelRequestRateLimitGroup2JSONString() string {
	ModelRequestRateLimitMutex.RLock()
	defer ModelRequestRateLimitMutex.RUnlock()

	jsonBytes, err := common.Marshal(ModelRequestRateLimitGroup)
	if err != nil {
		common.SysLog(common.LogText("error marshalling model ratio: %s", err.Error()))
	}
	return string(jsonBytes)
}

// Decode variable-length arrays first. Decoding into [2]int directly would
// accept truncated or padded records and null values as zero.
func parseModelRequestRateLimitGroups(value string) (map[string][2]int, error) {
	var entries map[string][]*int
	if err := common.UnmarshalJsonStr(value, &entries); err != nil {
		return nil, err
	}
	if entries == nil {
		return nil, errors.New("expected a pricing group limit map")
	}
	groups := make(map[string][2]int, len(entries))
	for group, pair := range entries {
		if group == "" || group != strings.TrimSpace(group) || len(pair) != 2 || pair[0] == nil || pair[1] == nil {
			return nil, errors.New("expected a group name and two request limits")
		}
		total, success := *pair[0], *pair[1]
		if total < 0 || success < 1 || int64(total) > maxModelRequestRateLimitCount || int64(success) > maxModelRequestRateLimitCount {
			return nil, errors.New("pricing group limits out of range")
		}
		groups[group] = [2]int{total, success}
	}
	return groups, nil
}

func UpdateModelRequestRateLimitGroupByJSONString(jsonStr string) error {
	groups, err := parseModelRequestRateLimitGroups(jsonStr)
	if err != nil {
		return err
	}
	ModelRequestRateLimitMutex.Lock()
	ModelRequestRateLimitGroup = groups
	ModelRequestRateLimitMutex.Unlock()
	return nil
}

func GetGroupRateLimit(group string) (totalCount, successCount int, found bool) {
	ModelRequestRateLimitMutex.RLock()
	defer ModelRequestRateLimitMutex.RUnlock()

	if ModelRequestRateLimitGroup == nil {
		return 0, 0, false
	}

	limits, found := ModelRequestRateLimitGroup[group]
	if !found {
		return 0, 0, false
	}
	return limits[0], limits[1], true
}

func CheckModelRequestRateLimitGroup(jsonStr string) error {
	_, err := parseModelRequestRateLimitGroups(jsonStr)
	return err
}
