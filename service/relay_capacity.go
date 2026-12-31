package service

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/go-redis/redis/v8"
	"github.com/google/uuid"
)

var relaySlots = struct {
	sync.Mutex
	counts map[string]int
}{counts: map[string]int{}}

// Each member is owned by a single attempt. Expiry recovers slots left by
// dead workers. Long streams refresh their members until the handler returns.
const relaySlotLease = time.Minute

const ChannelAtCapacity types.ErrorCode = "channel_at_capacity"

var acquireSlots = redis.NewScript(`
local t = redis.call("TIME")
local now = t[1] * 1000 + math.floor(t[2]/1000)
for i,key in ipairs(KEYS) do
  redis.call("ZREMRANGEBYSCORE",key,"-inf",now)
  if redis.call("ZCARD",key) >= tonumber(ARGV[i+2]) then return -i end
end
for _,key in ipairs(KEYS) do
  redis.call("ZADD",key,now+tonumber(ARGV[2]),ARGV[1])
  redis.call("PEXPIRE",key,ARGV[2])
end
return 1`)
var renewSlots = redis.NewScript(`
local t = redis.call("TIME")
local now = t[1] * 1000 + math.floor(t[2]/1000)
for _,key in ipairs(KEYS) do
  local score = redis.call("ZSCORE",key,ARGV[1])
  if not score or tonumber(score) <= now then return 0 end
end
for _,key in ipairs(KEYS) do
  redis.call("ZADD",key,now+tonumber(ARGV[2]),ARGV[1])
  redis.call("PEXPIRE",key,ARGV[2])
end
return 1`)

// AcquireRelayCapacity runs after funding is resolved and before a provider
// receives this attempt. A capacity rejection never changes funding sources.
func AcquireRelayCapacity(c *gin.Context, info *relaycommon.RelayInfo) (func(), *types.NewAPIError) {
	release, err := acquireRelaySlots(c, info)
	o := observation(c)
	if o == nil || info.IsChannelTest {
		return release, err
	}
	o.beginAttempt(c, info, err)
	if err != nil {
		return nil, err
	}
	return sync.OnceFunc(func() {
		defer release()
		o.endAttempt(c, info)
	}), nil
}

func acquireRelaySlots(c *gin.Context, info *relaycommon.RelayInfo) (func(), *types.NewAPIError) {
	var keys []string
	var limits []int
	if info.UserId > 0 {
		if info.BillingSource == BillingSourceSubscription {
			plan, err := model.GetSubscriptionPlanById(info.SubscriptionPlanId)
			if err != nil || plan == nil {
				return nil, types.NewError(errors.New("subscription limits unavailable"), types.ErrorCodeQueryDataError, types.ErrOptionWithSkipRetry())
			}
			if plan.ConcurrencyLimit > 0 {
				keys = append(keys, fmt.Sprintf("concurrency:{relay}:plan:%d:%d", info.UserId, plan.Id))
				limits = append(limits, plan.ConcurrencyLimit)
			}
		} else if group, ok := ratio_setting.GetUserGroupConfig(info.UserGroup); ok && group.WalletConcurrency > 0 {
			keys = append(keys, fmt.Sprintf("concurrency:{relay}:wallet:%d", info.UserId))
			limits = append(limits, group.WalletConcurrency)
		}
	}
	settings, _ := common.GetContextKeyType[dto.ChannelSettings](c, constant.ContextKeyChannelSetting)
	id := common.GetContextKeyInt(c, constant.ContextKeyChannelId)
	channelIndex := len(keys)
	if id > 0 && settings.ConcurrencyLimit > 0 {
		keys = append(keys, fmt.Sprintf("concurrency:{relay}:channel:%d", id))
		limits = append(limits, settings.ConcurrencyLimit)
	}
	if len(keys) == 0 {
		return func() {}, nil
	}
	denied := func(index int) *types.NewAPIError {
		code := types.ErrorCode("concurrency_limit")
		if index == channelIndex && index < len(keys) {
			code = ChannelAtCapacity
		}
		return types.NewErrorWithStatusCode(errors.New(i18n.T(c, i18n.MsgChannelConcurrencyExceeded)), code, http.StatusTooManyRequests, types.ErrOptionWithSkipRetry())
	}
	if !common.RedisEnabled {
		relaySlots.Lock()
		defer relaySlots.Unlock()
		for i, key := range keys {
			if relaySlots.counts[key] >= limits[i] {
				return nil, denied(i)
			}
		}
		for _, key := range keys {
			relaySlots.counts[key]++
		}
		return sync.OnceFunc(func() {
			relaySlots.Lock()
			defer relaySlots.Unlock()
			for _, key := range keys {
				relaySlots.counts[key]--
				if relaySlots.counts[key] == 0 {
					delete(relaySlots.counts, key)
				}
			}
		}), nil
	}
	db := common.RDB
	owner := uuid.NewString()
	args := []any{owner, relaySlotLease.Milliseconds()}
	for _, cap := range limits {
		args = append(args, cap)
	}
	admitted, err := acquireSlots.Run(c.Request.Context(), db, keys, args...).Int()
	if err != nil {
		return nil, types.NewErrorWithStatusCode(errors.New("concurrency service unavailable"), types.ErrorCodeQueryDataError, http.StatusServiceUnavailable, types.ErrOptionWithSkipRetry())
	}
	if admitted != 1 {
		return nil, denied(-admitted - 1)
	}
	original := c.Request
	ctx, cancel := context.WithCancel(original.Context())
	c.Request = original.WithContext(ctx)
	stop := make(chan struct{})
	done := make(chan struct{})
	go func() {
		defer close(done)
		tick := time.NewTicker(relaySlotLease / 3)
		defer tick.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-stop:
				return
			case <-tick.C:
				renewCtx, finish := context.WithTimeout(context.Background(), relaySlotLease/3)
				renewed, err := renewSlots.Run(renewCtx, db, keys, owner, relaySlotLease.Milliseconds()).Int()
				finish()
				if err != nil || renewed != 1 {
					cancel()
					return
				}
			}
		}
	}()
	return sync.OnceFunc(func() {
		close(stop)
		<-done
		if c.Request.Context() == ctx {
			c.Request = original
		}
		cancel()
		cleanup, finish := context.WithTimeout(context.Background(), relaySlotLease/3)
		defer finish()
		pipe := db.Pipeline()
		for _, key := range keys {
			pipe.ZRem(cleanup, key, owner)
		}
		_, _ = pipe.Exec(cleanup)
	}), nil
}
