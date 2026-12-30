package middleware

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync/atomic"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestModelRedisRateLimitUsesUTCRegardlessOfLocalTimezone(t *testing.T) {
	_, redisClient := useRateLimitMiniRedis(t)
	previousLocation := time.Local
	time.Local = time.FixedZone("test-utc-plus-eight", 8*60*60)
	t.Cleanup(func() { time.Local = previousLocation })

	ctx := context.Background()
	recordKey := "rateLimit:model-utc-record"
	complete, err := reserveRedisModelRequest(ctx, redisClient, recordKey, 2, time.Minute)
	require.NoError(t, err)
	require.NotNil(t, complete)
	complete(true)
	recorded, err := redisClient.LIndex(ctx, recordKey, 0).Result()
	require.NoError(t, err)
	recordedAt, err := time.Parse(modelRateLimitTimeFormat, recorded)
	require.NoError(t, err)
	assert.WithinDuration(t, time.Now().UTC(), recordedAt, 2*time.Second)

	checkKey := "rateLimit:model-utc-check"
	withinWindow := time.Now().UTC().Add(-30 * time.Second).Format(modelRateLimitTimeFormat)
	_, err = redisClient.LPush(ctx, checkKey, withinWindow, withinWindow).Result()
	require.NoError(t, err)
	complete, err = reserveRedisModelRequest(ctx, redisClient, checkKey, 2, time.Minute)
	require.NoError(t, err)
	assert.Nil(t, complete, "an existing UTC timestamp inside the window must remain limited on a non-UTC host")
}

var modelRateLimitTestUsers atomic.Int64

func TestModelRateLimitStreamFailuresDoNotConsumeSuccessLimit(t *testing.T) {
	require.NoError(t, i18n.Init())
	for _, backend := range []string{"memory", "redis"} {
		for _, totalLimit := range []int{0, 2} {
			t.Run(fmt.Sprintf("%s/total=%d", backend, totalLimit), func(t *testing.T) {
				subject := strconv.Itoa(7200000 + int(modelRateLimitTestUsers.Add(1)))
				handler := memoryRateLimitHandler(subject, 60, totalLimit, 1)
				if backend == "redis" {
					useRateLimitMiniRedis(t)
					handler = redisRateLimitHandler(subject, 60, totalLimit, 1)
				}
				router := gin.New()
				router.GET("/:outcome", handler, func(c *gin.Context) {
					status := relaycommon.NewStreamStatus()
					if c.Param("outcome") == "failed" {
						status.MarkFailed("server_error", "", 0)
					} else {
						status.MarkCompleted()
					}
					common.SetContextKey(c, constant.ContextKeyResponseStreamStatus, status)
					c.Status(http.StatusOK)
				})
				assert.Equal(t, http.StatusOK, performRateLimitRequest(router, "/failed", "127.0.0.1:1000").Code)
				if totalLimit > 0 {
					assert.Equal(t, http.StatusOK, performRateLimitRequest(router, "/failed", "127.0.0.1:1000").Code)
				} else {
					assert.Equal(t, http.StatusOK, performRateLimitRequest(router, "/completed", "127.0.0.1:1000").Code)
				}
				assert.Equal(t, http.StatusTooManyRequests, performRateLimitRequest(router, "/completed", "127.0.0.1:1000").Code)
			})
		}
	}
}

func TestModelRateLimitReservesConcurrentSuccessAdmission(t *testing.T) {
	require.NoError(t, i18n.Init())
	for _, backend := range []string{"memory", "redis"} {
		t.Run(backend, func(t *testing.T) {
			subject := strconv.Itoa(7200000 + int(modelRateLimitTestUsers.Add(1)))
			entered, release, result := make(chan struct{}), make(chan struct{}), make(chan int, 1)
			router := gin.New()
			handler := memoryRateLimitHandler(subject, 60, 0, 1)
			if backend == "redis" {
				useRateLimitMiniRedis(t)
				handler = redisRateLimitHandler(subject, 60, 0, 1)
			}
			router.GET("/:outcome", handler, func(c *gin.Context) {
				if c.Param("outcome") == "failed" {
					close(entered)
					<-release
					status := relaycommon.NewStreamStatus()
					status.MarkFailed("server_error", "", 0)
					common.SetContextKey(c, constant.ContextKeyResponseStreamStatus, status)
				}
				c.Status(http.StatusOK)
			})
			go func() {
				result <- performRateLimitRequest(router, "/failed", "127.0.0.1:1000").Code
			}()
			select {
			case <-entered:
			case code := <-result:
				t.Fatalf("first request rejected with %d", code)
			}
			assert.Equal(t, http.StatusTooManyRequests, performRateLimitRequest(router, "/completed", "127.0.0.1:1000").Code)
			close(release)
			require.Equal(t, http.StatusOK, <-result)
			assert.Equal(t, http.StatusOK, performRateLimitRequest(router, "/completed", "127.0.0.1:1000").Code)
			assert.Equal(t, http.StatusTooManyRequests, performRateLimitRequest(router, "/completed", "127.0.0.1:1000").Code)
		})
	}
}

// The memory limiter answers like the Redis limiter: an OpenAI error body
// naming the limit that was reached, not an empty 429.
func TestModelMemoryRateLimitRejectionsReturnOpenAIError(t *testing.T) {
	require.NoError(t, i18n.Init())
	for _, tc := range []struct {
		name                     string
		totalLimit, successLimit int
		messageKey               string
	}{
		{name: "total", totalLimit: 1, messageKey: i18n.MsgRateLimitTotalReached},
		{name: "success", successLimit: 1, messageKey: i18n.MsgRateLimitReached},
	} {
		t.Run(tc.name, func(t *testing.T) {
			subject := strconv.Itoa(7200000 + int(modelRateLimitTestUsers.Add(1)))
			router := gin.New()
			router.GET("/", func(c *gin.Context) {
				c.Set(common.RequestIdKey, "req-limited")
			}, memoryRateLimitHandler(subject, 60, tc.totalLimit, tc.successLimit), func(c *gin.Context) {
				c.Status(http.StatusOK)
			})
			require.Equal(t, http.StatusOK, performRateLimitRequest(router, "/", "127.0.0.1:1000").Code)

			resp := performRateLimitRequest(router, "/", "127.0.0.1:1000")
			assert.Equal(t, http.StatusTooManyRequests, resp.Code)
			message := i18n.Translate("", tc.messageKey, map[string]any{"Minutes": setting.ModelRequestRateLimitDurationMinutes, "Max": 1})
			want, err := common.Marshal(gin.H{"error": gin.H{
				"message": common.MessageWithRequestId(message, "req-limited"),
				"type":    "new_api_error",
				"code":    "",
			}})
			require.NoError(t, err)
			assert.JSONEq(t, string(want), resp.Body.String())
		})
	}
}

// A group with its own limit counts each user's requests on its own; groups
// without one keep sharing the user's global limit.
func TestModelRateLimitCountsConfiguredGroupsSeparately(t *testing.T) {
	require.NoError(t, i18n.Init())
	previousEnabled, previousMinutes := setting.ModelRequestRateLimitEnabled, setting.ModelRequestRateLimitDurationMinutes
	previousTotal, previousSuccess := setting.ModelRequestRateLimitCount, setting.ModelRequestRateLimitSuccessCount
	previousGroups, previousRedisEnabled := setting.ModelRequestRateLimitGroup, common.RedisEnabled
	t.Cleanup(func() {
		setting.ModelRequestRateLimitEnabled, setting.ModelRequestRateLimitDurationMinutes = previousEnabled, previousMinutes
		setting.ModelRequestRateLimitCount, setting.ModelRequestRateLimitSuccessCount = previousTotal, previousSuccess
		setting.ModelRequestRateLimitGroup, common.RedisEnabled = previousGroups, previousRedisEnabled
	})
	setting.ModelRequestRateLimitEnabled, setting.ModelRequestRateLimitDurationMinutes = true, 1
	common.RedisEnabled = false

	// Groups a and b have their own limits; c and d have none and share the global one.
	steps := []struct {
		group string
		want  int
	}{
		{"a", http.StatusOK}, {"a", http.StatusTooManyRequests},
		{"b", http.StatusOK}, {"b", http.StatusTooManyRequests},
		{"c", http.StatusOK}, {"d", http.StatusTooManyRequests},
	}
	for _, tc := range []struct {
		backend, limit string
		counts         [2]int // [total, success] for groups a and b and for the global limit
	}{
		{"memory", "success", [2]int{0, 1}},
		{"redis", "success", [2]int{0, 1}},
		{"memory", "total", [2]int{1, 1000}},
		{"redis", "total", [2]int{1, 1000}},
	} {
		t.Run(tc.backend+"/"+tc.limit, func(t *testing.T) {
			if tc.backend == "redis" {
				useRateLimitMiniRedis(t)
			}
			setting.ModelRequestRateLimitCount, setting.ModelRequestRateLimitSuccessCount = tc.counts[0], tc.counts[1]
			setting.ModelRequestRateLimitGroup = map[string][2]int{"a": tc.counts, "b": tc.counts}
			userID := 7200000 + int(modelRateLimitTestUsers.Add(1))
			router := gin.New()
			router.GET("/:group", func(c *gin.Context) {
				c.Set("id", userID)
				common.SetContextKey(c, constant.ContextKeyTokenGroup, c.Param("group"))
			}, ModelRequestRateLimit(), func(c *gin.Context) {
				c.Status(http.StatusOK)
			})

			for _, step := range steps {
				assert.Equal(t, step.want, performRateLimitRequest(router, "/"+step.group, "127.0.0.1:1000").Code, "group %s", step.group)
			}
		})
	}
}

func TestAccountAndChannelLimits(t *testing.T) {
	db := setupChannelRoutingTestDB(t, "sqlite")
	require.NoError(t, db.AutoMigrate(&model.SubscriptionPlan{}))
	plan := model.SubscriptionPlan{Id: 840013, Title: "limited", ConcurrencyLimit: 1}
	require.NoError(t, db.Create(&plan).Error)
	require.NoError(t, model.PurgeSubscriptionPlanCache())
	t.Cleanup(func() { assert.NoError(t, model.PurgeSubscriptionPlanCache()) })
	require.NoError(t, i18n.Init())
	previousGroups, redisOn, enabled, limit := ratio_setting.GetUserGroupsCopy(), common.RedisEnabled, setting.ModelRequestRateLimitEnabled, setting.ModelRequestRateLimitCount
	t.Cleanup(func() {
		require.NoError(t, ratio_setting.UpdateUserGroupsFromMap(previousGroups))
		common.RedisEnabled, setting.ModelRequestRateLimitEnabled, setting.ModelRequestRateLimitCount = redisOn, enabled, limit
	})
	group := ratio_setting.UserGroupConfig{WalletConcurrency: 1, RequestLimit: 2, RequestWindowMinutes: 3, DiscountRatio: 1}
	for _, distributed := range []bool{false, true} {
		t.Run(fmt.Sprintf("redis=%t", distributed), func(t *testing.T) {
			if distributed {
				useRateLimitMiniRedis(t)
			} else {
				common.RedisEnabled = false
			}
			require.NoError(t, ratio_setting.UpdateUserGroupsFromMap(map[string]ratio_setting.UserGroupConfig{"vip": group}))
			setting.ModelRequestRateLimitEnabled = false
			account := int(modelRateLimitTestUsers.Add(1)) + 890000
			router := gin.New()
			router.GET("/:group", func(c *gin.Context) {
				c.Set("id", account)
				common.SetContextKey(c, constant.ContextKeyUserGroup, "vip")
				common.SetContextKey(c, constant.ContextKeyUsingGroup, c.Param("group"))
				common.SetContextKey(c, constant.ContextKeyTokenId, account+len(c.Param("group")))
			}, ModelRequestRateLimit(), func(c *gin.Context) { c.Status(http.StatusOK) })
			for i, g := range []string{"a", "bb", "ccc"} {
				expected := http.StatusOK
				if i == 2 {
					expected = http.StatusTooManyRequests
				}
				assert.Equal(t, expected, performRateLimitRequest(router, "/"+g, "127.0.0.1:1000").Code)
			}
			account++
			assert.Equal(t, http.StatusOK, performRateLimitRequest(router, "/a", "127.0.0.1:1000").Code)
			account--
			groupOff := group
			groupOff.RequestLimit = 0
			require.NoError(t, ratio_setting.UpdateUserGroupsFromMap(map[string]ratio_setting.UserGroupConfig{"vip": groupOff}))
			assert.Equal(t, http.StatusOK, performRateLimitRequest(router, "/a", "127.0.0.1:1000").Code)
			setting.ModelRequestRateLimitEnabled, setting.ModelRequestRateLimitCount = true, 1
			assert.Equal(t, http.StatusOK, performRateLimitRequest(router, "/a", "127.0.0.1:1000").Code)
			assert.Equal(t, http.StatusTooManyRequests, performRateLimitRequest(router, "/a", "127.0.0.1:1000").Code)
			c, _ := gin.CreateTestContext(httptest.NewRecorder())
			c.Request = httptest.NewRequest("POST", "/v1/chat/completions", nil)
			common.SetContextKey(c, constant.ContextKeyChannelSetting, dto.ChannelSettings{ConcurrencyLimit: 2})
			common.SetContextKey(c, constant.ContextKeyChannelId, 12)
			info := &relaycommon.RelayInfo{UserId: account, UserGroup: "vip", BillingSource: service.BillingSourceWallet}
			release, apiErr := service.AcquireRelayCapacity(c, info)
			require.Nil(t, apiErr)
			defer release()
			_, apiErr = service.AcquireRelayCapacity(c, info)
			require.NotNil(t, apiErr)
			assert.Equal(t, http.StatusTooManyRequests, apiErr.StatusCode)
			info.UserId++
			c2, _ := gin.CreateTestContext(httptest.NewRecorder())
			c2.Request = httptest.NewRequest("POST", "/v1/chat/completions", nil)
			common.SetContextKey(c2, constant.ContextKeyChannelSetting, dto.ChannelSettings{ConcurrencyLimit: 2})
			common.SetContextKey(c2, constant.ContextKeyChannelId, 12)
			// The same account may occupy one wallet and one plan slot,
			// both count towards this channel's shared cap.
			sub := &relaycommon.RelayInfo{UserId: account, UserGroup: "vip", BillingSource: service.BillingSourceSubscription, SubscriptionPlanId: plan.Id}
			original := c2.Request
			releasePlan, apiErr := service.AcquireRelayCapacity(c2, sub)
			require.Nil(t, apiErr)
			defer releasePlan()
			_, apiErr = service.AcquireRelayCapacity(c2, sub)
			require.NotNil(t, apiErr)
			assert.Equal(t, "concurrency_limit", string(apiErr.GetErrorCode()))
			_, apiErr = service.AcquireRelayCapacity(c2, info)
			require.NotNil(t, apiErr)
			assert.Equal(t, service.ChannelAtCapacity, apiErr.GetErrorCode())
			releasePlan()
			assert.Same(t, original, c2.Request)
			assert.NoError(t, original.Context().Err())
			releaseSecond, apiErr := service.AcquireRelayCapacity(c2, info)
			require.Nil(t, apiErr)
			defer releaseSecond()
			info.UserId++
			_, apiErr = service.AcquireRelayCapacity(c, info)
			require.NotNil(t, apiErr)
			assert.Equal(t, http.StatusTooManyRequests, apiErr.StatusCode)
			release()
			release()
			releaseThird, apiErr := service.AcquireRelayCapacity(c, info)
			require.Nil(t, apiErr)
			releaseThird()
		})
	}
}
