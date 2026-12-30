package middleware

import (
	"context"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/common/limiter"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/i18n"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/google/uuid"

	"github.com/gin-gonic/gin"
	"github.com/go-redis/redis/v8"
)

const (
	ModelRequestRateLimitCountMark        = "MRRL"
	ModelRequestRateLimitSuccessCountMark = "MRRLS"
	modelRateLimitTimeFormat              = "2006-01-02T15:04:05.000Z"
)

// Keep the UTC list written by previous versions. The most recent N successes
// and the requests still in flight must fit within the same per-account limit.
// A dead worker loses its reservations, while live streams renew theirs.
const modelRequestLease = time.Minute

var reserveModelSuccess = redis.NewScript(`
local t = redis.call("TIME")
local now = t[1]*1000 + math.floor(t[2]/1000)
redis.call("ZREMRANGEBYSCORE", KEYS[2], "-inf", now)
local remaining = tonumber(ARGV[1]) - redis.call("ZCARD", KEYS[2])
if remaining <= 0 then return 0 end
local oldest = redis.call("LINDEX", KEYS[1], remaining-1)
if oldest and oldest > ARGV[2] then return 0 end
redis.call("ZADD", KEYS[2], now+tonumber(ARGV[3]), ARGV[4])
redis.call("PEXPIRE", KEYS[2], ARGV[3])
return 1`)

var renewModelSuccess = redis.NewScript(`
local t = redis.call("TIME")
local now = t[1]*1000 + math.floor(t[2]/1000)
if not redis.call("ZSCORE", KEYS[1], ARGV[1]) then return 0 end
redis.call("ZADD", KEYS[1], now+tonumber(ARGV[2]), ARGV[1])
redis.call("PEXPIRE", KEYS[1], ARGV[2])
return 1`)

var completeModelSuccess = redis.NewScript(`
if redis.call("ZREM", KEYS[2], ARGV[1]) == 1 and ARGV[2] ~= "" then
  redis.call("LPUSH", KEYS[1], ARGV[2])
  redis.call("LTRIM", KEYS[1], 0, tonumber(ARGV[3])-1)
  redis.call("EXPIRE", KEYS[1], ARGV[4])
end
return 1`)

func reserveRedisModelRequest(ctx context.Context, rdb *redis.Client, key string, limit int, window time.Duration) (func(bool), error) {
	// The hash tag puts the pending set in the same slot as the legacy list.
	keys := []string{key, "rateLimit:pending:{" + key + "}"}
	id := uuid.NewString()
	cutoff := time.Now().UTC().Add(-window).Format(modelRateLimitTimeFormat)
	admitted, err := reserveModelSuccess.Run(ctx, rdb, keys, limit, cutoff, modelRequestLease.Milliseconds(), id).Int()
	if err != nil || admitted == 0 {
		return nil, err
	}

	lease, stop := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(modelRequestLease / 3)
		defer ticker.Stop()
		for {
			select {
			case <-lease.Done():
				return
			case <-ticker.C:
				renewed, err := renewModelSuccess.Run(lease, rdb, keys[1:], id, modelRequestLease.Milliseconds()).Int()
				if err != nil && lease.Err() == nil {
					common.SysLog(common.LogText("failed to renew the successful request reservation: %s", err.Error()))
					continue
				}
				if renewed == 0 {
					return
				}
			}
		}
	}()
	return func(success bool) {
		stop()
		<-done
		timestamp := ""
		if success {
			timestamp = time.Now().UTC().Format(modelRateLimitTimeFormat)
		}
		// Finalize independently of the HTTP context, including on disconnect.
		if err := completeModelSuccess.Run(context.Background(), rdb, keys, id, timestamp, limit, int64(window/time.Second)).Err(); err != nil {
			common.SysLog(common.LogText("failed to finalize the successful request reservation: %s", err.Error()))
		}
	}, nil
}

// Redis限流处理器
func redisRateLimitHandler(subject string, duration int64, totalMaxCount, successMaxCount int) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx := c.Request.Context()
		rdb := common.RDB
		success := false
		if successMaxCount > 0 {
			key := fmt.Sprintf("rateLimit:%s:%s", ModelRequestRateLimitSuccessCountMark, subject)
			complete, err := reserveRedisModelRequest(ctx, rdb, key, successMaxCount, time.Duration(duration)*time.Second)
			if err != nil {
				common.SysLog(common.LogText("failed to check the successful request limit: %s", err.Error()))
				abortWithOpenAiMessage(c, http.StatusInternalServerError, "rate_limit_check_failed")
				return
			}
			if complete == nil {
				abortWithOpenAiMessage(c, http.StatusTooManyRequests, i18n.T(c, i18n.MsgRateLimitReached, map[string]any{"Minutes": duration / 60, "Max": successMaxCount}))
				return
			}
			defer func() { complete(success) }()
		}
		if totalMaxCount > 0 {
			totalKey := fmt.Sprintf("rateLimit:%s", subject)
			// 初始化
			tb := limiter.New(ctx, rdb)
			allowed, err := tb.Allow(
				ctx,
				totalKey,
				limiter.WithCapacity(rateLimitCapacity(totalMaxCount, duration)),
				limiter.WithRate(int64(totalMaxCount)),
				limiter.WithRequested(duration),
			)

			if err != nil {
				fmt.Println(common.LogText("failed to check the total request limit: %s", err.Error()))
				abortWithOpenAiMessage(c, http.StatusInternalServerError, "rate_limit_check_failed")
				return
			}

			if !allowed {
				abortWithOpenAiMessage(c, http.StatusTooManyRequests, i18n.T(c, i18n.MsgRateLimitTotalReached, map[string]any{"Minutes": duration / 60, "Max": totalMaxCount}))
				return
			}
		}

		c.Next()
		success = modelRequestSucceeded(c)
	}
}

var modelLimiter common.InMemoryRateLimiter

// 内存限流处理器
func memoryRateLimitHandler(subject string, duration int64, totalMaxCount, successMaxCount int) gin.HandlerFunc {
	window := time.Duration(duration) * time.Second
	modelLimiter.Init(window)
	modelLimiter.ExtendExpiration(window)

	return func(c *gin.Context) {
		totalKey := ModelRequestRateLimitCountMark + subject
		successKey := ModelRequestRateLimitSuccessCountMark + subject

		// 1. 检查总请求数限制（当totalMaxCount为0时跳过）
		if totalMaxCount > 0 && !modelLimiter.Request(totalKey, totalMaxCount, duration) {
			abortWithOpenAiMessage(c, http.StatusTooManyRequests, i18n.T(c, i18n.MsgRateLimitTotalReached, map[string]any{"Minutes": duration / 60, "Max": totalMaxCount}))
			return
		}

		var reservation *common.RateLimitReservation
		if successMaxCount > 0 {
			reservation = modelLimiter.Reserve(successKey, successMaxCount, duration)
			if reservation == nil {
				abortWithOpenAiMessage(c, http.StatusTooManyRequests, i18n.T(c, i18n.MsgRateLimitReached, map[string]any{"Minutes": duration / 60, "Max": successMaxCount}))
				return
			}
			defer reservation.Complete(false)
		}

		// 3. 处理请求
		c.Next()

		// 4. 如果请求成功，记录到实际的成功请求计数中
		reservation.Complete(modelRequestSucceeded(c))
	}
}

func modelRequestSucceeded(c *gin.Context) bool {
	status, _ := common.GetContextKeyType[*relaycommon.StreamStatus](c, constant.ContextKeyResponseStreamStatus)
	return c.Writer.Status() < 400 && !status.ResponseFailed()
}

// User-group limits are shared by all tokens, payment sources and pricing
// groups of the account. The Redis check and insert form one sliding window.
var accountRequests = redis.NewScript(`
local t=redis.call("TIME")
local now=t[1]*1000+math.floor(t[2]/1000)
redis.call("ZREMRANGEBYSCORE",KEYS[1],"-inf",now-tonumber(ARGV[1]))
if redis.call("ZCARD",KEYS[1])>=tonumber(ARGV[2]) then return 0 end
redis.call("ZADD",KEYS[1],now,ARGV[3])
redis.call("PEXPIRE",KEYS[1],ARGV[1])
return 1`)

var accountLimiter common.InMemoryRateLimiter

func admitAccountRequest(c *gin.Context) bool {
	group, found := ratio_setting.GetUserGroupConfig(common.GetContextKeyString(c, constant.ContextKeyUserGroup))
	if !found || group.RequestLimit <= 0 {
		return true
	}
	duration := time.Duration(group.RequestWindowMinutes) * time.Minute
	key := "rateLimit:account:" + strconv.Itoa(c.GetInt("id"))
	if common.RedisEnabled {
		n, err := accountRequests.Run(c.Request.Context(), common.RDB, []string{key}, duration.Milliseconds(), group.RequestLimit, uuid.NewString()).Int()
		if err != nil {
			abortWithOpenAiMessage(c, http.StatusServiceUnavailable, "rate_limit_check_failed")
			return false
		}
		if n == 1 {
			return true
		}
	} else {
		accountLimiter.Init(duration)
		accountLimiter.ExtendExpiration(duration)
		if accountLimiter.Request(key, group.RequestLimit, rateLimitDurationSeconds(group.RequestWindowMinutes)) {
			return true
		}
	}
	abortWithOpenAiMessage(c, http.StatusTooManyRequests, i18n.T(c, i18n.MsgRateLimitTotalReached, map[string]any{"Minutes": group.RequestWindowMinutes, "Max": group.RequestLimit}))
	return false
}

// ModelRequestRateLimit 模型请求限流中间件
func ModelRequestRateLimit() func(c *gin.Context) {
	return func(c *gin.Context) {
		if !admitAccountRequest(c) {
			return
		}
		// 获取分组（优先使用解析后的定价分组，兼容回退到令牌分组和用户分组）
		group := common.GetContextKeyString(c, constant.ContextKeyUsingGroup)
		if group == "" {
			group = common.GetContextKeyString(c, constant.ContextKeyTokenGroup)
		}
		if group == "" {
			group = common.GetContextKeyString(c, constant.ContextKeyUserGroup)
		}

		// 获取分组的限流配置。配置了独立限流的分组按用户和分组单独计数，
		// 其余分组共用该用户的全局计数
		subject := strconv.Itoa(c.GetInt("id"))
		// Option updates publish the scalar settings under OptionMapRWMutex.
		common.OptionMapRWMutex.RLock()
		enabled := setting.ModelRequestRateLimitEnabled
		minutes := setting.ModelRequestRateLimitDurationMinutes
		totalMaxCount, successMaxCount := setting.ModelRequestRateLimitCount, setting.ModelRequestRateLimitSuccessCount
		groupTotalCount, groupSuccessCount, found := setting.GetGroupRateLimit(group)
		common.OptionMapRWMutex.RUnlock()
		if !enabled || minutes <= 0 {
			c.Next()
			return
		}
		duration := rateLimitDurationSeconds(minutes)
		if found {
			totalMaxCount = groupTotalCount
			successMaxCount = groupSuccessCount
			subject += ":" + group
		}

		// 根据存储类型选择并执行限流处理器
		if common.RedisEnabled {
			redisRateLimitHandler(subject, duration, totalMaxCount, successMaxCount)(c)
		} else {
			memoryRateLimitHandler(subject, duration, totalMaxCount, successMaxCount)(c)
		}
	}
}

func rateLimitDurationSeconds(durationMinutes int) int64 {
	if durationMinutes <= 0 {
		return 0
	}
	minutes := int64(durationMinutes)
	return min(minutes, math.MaxInt64/int64(time.Minute)) * 60
}

func rateLimitCapacity(count int, durationSeconds int64) int64 {
	if count <= 0 || durationSeconds <= 0 {
		return 0
	}
	c := int64(count)
	if c > math.MaxInt64/durationSeconds {
		return math.MaxInt64
	}
	return c * durationSeconds
}
