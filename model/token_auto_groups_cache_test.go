package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTokenAutoGroupsRoundTripThroughRedisHashCache(t *testing.T) {
	useUserCacheMiniRedis(t)
	token := Token{
		Id:         42,
		UserId:     7,
		Key:        "token-auto-groups-cache-key",
		Name:       "auto-cache",
		Group:      "auto",
		AutoGroups: `["vip","default"]`,
	}

	require.NoError(t, cacheSetTokenForTest(token))
	cached, err := cacheGetTokenByKey(token.Key)
	require.NoError(t, err)
	assert.Equal(t, token.AutoGroups, cached.AutoGroups)
	groups, err := cached.GetAutoGroups()
	require.NoError(t, err)
	assert.Equal(t, []string{"vip", "default"}, groups)
}

func TestTokenAllowUserQuotaQueryRoundTripsThroughRedisHashCache(t *testing.T) {
	server := useUserCacheMiniRedis(t)
	token := Token{Id: 43, UserId: 7, Key: "token-user-quota-cache-key", Name: "user-quota-cache", AllowUserQuotaQuery: true}

	initialized, err := cacheInitToken(token)
	require.NoError(t, err)
	require.Equal(t, 1, initialized)
	cached, err := cacheGetTokenByKey(token.Key)
	require.NoError(t, err)
	assert.True(t, cached.AllowUserQuotaQuery)
	assert.Positive(t, server.TTL(getTokenCacheKey(token.Key)))
}

func TestTokenUpdateSynchronouslyNarrowsPreheatedAutoGroupsCache(t *testing.T) {
	truncateTables(t)
	useUserCacheMiniRedis(t)
	token := Token{
		UserId:          7,
		Key:             "token-auto-groups-update-cache-key",
		Name:            "auto-cache-update",
		Status:          common.TokenStatusEnabled,
		ExpiredTime:     -1,
		UnlimitedQuota:  true,
		Group:           "auto",
		CrossGroupRetry: true,
		AutoGroups:      `["default","vip"]`,
	}
	require.NoError(t, token.Insert())
	require.NoError(t, cacheSetTokenForTest(token))

	preheated, err := cacheGetTokenByKey(token.Key)
	require.NoError(t, err)
	assert.JSONEq(t, `["default","vip"]`, preheated.AutoGroups)

	require.NoError(t, token.SetAutoGroups([]string{"vip"}))
	require.NoError(t, token.Update())
	// Update 是限制性变更：写库前删除缓存并设置 fence。缓存不再提供旧的
	// 宽分组值，下一次读取必须看到收紧后的分组。
	_, cacheErr := cacheGetTokenByKey(token.Key)
	require.Error(t, cacheErr, "the pre-update cache entry must be invalidated")
	reloaded, err := GetTokenByKey(token.Key, false)
	require.NoError(t, err)
	assert.JSONEq(t, `["vip"]`, reloaded.AutoGroups)
}

// cacheSetTokenForTest 以测试身份写入完整 token 缓存（含额度字段），
// 模拟“已水合”的缓存状态。
func cacheSetTokenForTest(token Token) error {
	_, err := cacheInitToken(token)
	return err
}

func TestTokenValidityAndPaginatedStatus(t *testing.T) {
	for _, cached := range []bool{false, true} {
		name := "database"
		if cached {
			name = "cache"
		}
		t.Run(name, func(t *testing.T) {
			truncateTables(t)
			if cached {
				useUserCacheMiniRedis(t)
			}
			expired := Token{UserId: 7, Key: "expired-active", Status: common.TokenStatusEnabled, ExpiredTime: common.GetTimestamp(), UnlimitedQuota: true}
			disabled := Token{UserId: 7, Key: "expired-disabled", Status: common.TokenStatusDisabled, ExpiredTime: 1, UnlimitedQuota: true}
			empty := Token{UserId: 7, Key: "empty", Status: common.TokenStatusEnabled, ExpiredTime: -1}
			active := Token{UserId: 7, Key: "active", Status: common.TokenStatusEnabled, ExpiredTime: -1, UnlimitedQuota: true}
			other := Token{UserId: 8, Key: "other-user", Status: common.TokenStatusEnabled, ExpiredTime: 1}
			for _, token := range []*Token{&expired, &disabled, &empty, &active, &other} {
				require.NoError(t, token.Insert())
				if cached {
					require.NoError(t, cacheSetTokenForTest(*token))
				}
			}
			for _, token := range []*Token{&expired, &disabled, &empty} {
				_, err := ValidateUserToken(token.Key)
				require.ErrorIs(t, err, ErrTokenInvalid)
			}
			_, err := ValidateUserToken(active.Key)
			require.NoError(t, err)
			rows, total, err := SearchUserTokens(7, "", "", common.TokenStatusExpired, 1, 1)
			require.NoError(t, err)
			require.Len(t, rows, 1)
			assert.EqualValues(t, 2, total)
			assert.Equal(t, expired.Id, rows[0].Id)
			assert.Equal(t, common.TokenStatusEnabled, rows[0].Status)
			_, total, err = SearchUserTokens(7, "", "", common.TokenStatusEnabled, 0, 10)
			require.NoError(t, err)
			assert.EqualValues(t, 3, total)
			rows, total, err = SearchUserTokens(7, "", "", common.TokenStatusExhausted, 0, 10)
			require.NoError(t, err)
			require.Len(t, rows, 1)
			assert.EqualValues(t, 1, total)
			assert.Equal(t, empty.Id, rows[0].Id)
		})
	}
}
