package middleware

import (
	"net/http"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"

	"github.com/gin-gonic/gin"
)

const (
	EmailVerificationRateLimitMark = "EV"
	EmailVerificationMaxRequests   = 2  // 30秒内最多2次
	EmailVerificationDuration      = 30 // 30秒时间窗口
)

func EmailVerificationRateLimit() gin.HandlerFunc {
	return emailRateLimit(func(c *gin.Context) string {
		return redisIPRateLimitKey(EmailVerificationRateLimitMark, c.ClientIP())
	})
}

// EmailRecipientRateLimit shares one budget across both public delivery
// flows, after challenge validation and before checking account existence.
func EmailRecipientRateLimit() gin.HandlerFunc {
	return emailRateLimit(func(c *gin.Context) string {
		email := model.NormalizeEmail(c.Query("email"))
		digest := common.GenerateHMACWithKey([]byte("email-rate-v1:"+common.SessionSecret), email)
		return redisRateLimitNamespace + ":recipient:" + digest
	})
}

func emailRateLimit(keyFor func(*gin.Context) string) gin.HandlerFunc {
	limit := common.GetEnvOrDefault("EMAIL_VERIFICATION_RATE_LIMIT", EmailVerificationMaxRequests)
	if limit <= 0 {
		limit = EmailVerificationMaxRequests
	}
	duration := int64(common.GetEnvOrDefault("EMAIL_VERIFICATION_RATE_LIMIT_DURATION", EmailVerificationDuration))
	if duration <= 0 || duration > int64(common.RateLimitKeyExpirationDuration/time.Second) {
		duration = EmailVerificationDuration
	}
	// Initialize the fallback before the first concurrent Redis failure.
	inMemoryRateLimiter.Init(common.RateLimitKeyExpirationDuration)
	return func(c *gin.Context) {
		key := keyFor(c)
		if common.RedisEnabled {
			allowed, _, ttl, err := redisFixedWindowTake(c.Request.Context(), key, limit, duration)
			if err == nil {
				if !allowed {
					if ttl <= 0 {
						ttl = duration
					}
					common.ApiErrorStatus(c, http.StatusTooManyRequests, common.NewMessage("Please wait {{seconds}} seconds before requesting another verification code.", map[string]any{"seconds": ttl}))
					c.Abort()
					return
				}
				c.Next()
				return
			}
		}
		if !inMemoryRateLimiter.Request(key, limit, duration) {
			common.ApiErrorStatus(c, http.StatusTooManyRequests, common.NewMessage("Please wait before requesting another verification code."))
			c.Abort()
			return
		}
		c.Next()
	}
}
