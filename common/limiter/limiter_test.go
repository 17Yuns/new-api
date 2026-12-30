package limiter

import (
	"context"
	"testing"
	"time"

	"github.com/alicebob/miniredis/v2"
	"github.com/go-redis/redis/v8"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func useLimiterMiniRedis(t *testing.T) (*miniredis.Miniredis, *redis.Client) {
	t.Helper()

	redisServer := miniredis.RunT(t)
	redisClient := redis.NewClient(&redis.Options{Addr: redisServer.Addr()})
	require.NoError(t, redisClient.Ping(context.Background()).Err())

	t.Cleanup(func() { _ = redisClient.Close() })

	return redisServer, redisClient
}

func TestAllowFallsBackToEvalAfterScriptFlush(t *testing.T) {
	ctx := context.Background()
	_, redisClient := useLimiterMiniRedis(t)

	redisLimiter := New(ctx, redisClient)

	allowed, err := redisLimiter.Allow(
		ctx,
		"rateLimit:test-before-flush",
		WithCapacity(60),
		WithRate(60),
		WithRequested(60),
	)
	require.NoError(t, err)
	assert.True(t, allowed)

	exists, err := redisClient.ScriptExists(ctx, limitScript.Hash()).Result()
	require.NoError(t, err)
	require.Len(t, exists, 1)
	assert.True(t, exists[0])

	require.NoError(t, redisClient.ScriptFlush(ctx).Err())

	exists, err = redisClient.ScriptExists(ctx, limitScript.Hash()).Result()
	require.NoError(t, err)
	require.Len(t, exists, 1)
	assert.False(t, exists[0])

	allowed, err = redisLimiter.Allow(
		ctx,
		"rateLimit:test-after-flush",
		WithCapacity(60),
		WithRate(60),
		WithRequested(60),
	)
	require.NoError(t, err)
	assert.True(t, allowed)

	exists, err = redisClient.ScriptExists(ctx, limitScript.Hash()).Result()
	require.NoError(t, err)
	require.Len(t, exists, 1)
	assert.True(t, exists[0])
}

func TestIdleBucketExpiresOnlyAfterFullRefill(t *testing.T) {
	server, client := useLimiterMiniRedis(t)
	ctx := t.Context()
	limiter := New(ctx, client)
	const key = "rateLimit:account-and-group"
	server.SetTime(time.Unix(1700000000, 0))
	params := []Option{WithCapacity(120), WithRate(2), WithRequested(60)}
	for range 2 {
		allowed, err := limiter.Allow(ctx, key, params...)
		require.NoError(t, err)
		require.True(t, allowed)
	}
	server.FastForward(59 * time.Second)
	assert.True(t, server.Exists(key))
	server.FastForward(time.Second)
	assert.False(t, server.Exists(key))
	allowed, err := limiter.Allow(ctx, key, params...)
	require.NoError(t, err)
	assert.True(t, allowed)
}
