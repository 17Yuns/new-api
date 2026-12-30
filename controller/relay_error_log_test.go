package controller

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/service"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestProcessChannelErrorUsesSnapshotWithoutLeakingChannelMetadata(t *testing.T) {
	gin.SetMode(gin.TestMode)
	previousDB, previousLogDB := model.DB, model.LOG_DB
	previousRedisEnabled := common.RedisEnabled
	previousMainDatabaseType := common.MainDatabaseType()
	previousLogDatabaseType := common.LogDatabaseType()
	previousErrorLogEnabled := constant.ErrorLogEnabled

	database, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := database.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	require.NoError(t, database.AutoMigrate(&model.User{}, &model.Log{}, &model.Channel{}))
	model.DB, model.LOG_DB = database, database
	common.RedisEnabled = false
	common.SetDatabaseTypes(common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	constant.ErrorLogEnabled = true
	t.Cleanup(func() {
		model.DB, model.LOG_DB = previousDB, previousLogDB
		common.RedisEnabled = previousRedisEnabled
		common.SetDatabaseTypes(previousMainDatabaseType, previousLogDatabaseType)
		constant.ErrorLogEnabled = previousErrorLogEnabled
		require.NoError(t, sqlDB.Close())
	})

	require.NoError(t, database.Create(&model.User{Id: 7, Username: "log-owner", Group: "default", Setting: `{"record_ip_log":true}`}).Error)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
	ctx.Request.RemoteAddr = "203.0.113.42:54321"
	ctx.Request.Header.Set("User-Agent", "claude-cli/2.1.76 (external, cli)")
	ctx.Set("id", 7)
	ctx.Set("username", "log-owner")
	ctx.Set("token_name", "test-token")
	ctx.Set("token_id", 11)
	ctx.Set("original_model", "gpt-test")
	ctx.Set("group", "default")
	ctx.Set("channel_id", 202)
	ctx.Set("channel_name", "mutable-context-channel")
	ctx.Set("channel_type", 9)
	ctx.Set("use_channel", []string{"101"})
	common.SetContextKey(ctx, constant.ContextKeyRequestStartTime, time.Now().Add(-time.Second))

	channelSnapshot := types.ChannelError{
		ChannelId:   101,
		ChannelType: 1,
		ChannelName: "snapshot-channel",
		AutoBan:     false,
	}
	apiErr := types.NewOpenAIError(errors.New("upstream failed"), types.ErrorCodeBadResponseStatusCode, http.StatusBadGateway)

	processChannelError(ctx, channelSnapshot, apiErr, nil)

	var stored model.Log
	require.NoError(t, database.First(&stored).Error)
	assert.Equal(t, channelSnapshot.ChannelId, stored.ChannelId)
	assert.Equal(t, "203.0.113.42", stored.Ip)
	storedOther, err := common.StrToMap(stored.Other)
	require.NoError(t, err)
	assert.Equal(t, float64(http.StatusBadGateway), storedOther["status_code"])
	clientInfo, ok := storedOther["client_info"].(map[string]any)
	require.True(t, ok)
	assert.Equal(t, "claude_code", clientInfo["key"])
	assert.Equal(t, "Claude Code", clientInfo["name"])
	assert.Equal(t, "2.1.76", clientInfo["version"])
	for _, key := range []string{"channel_id", "channel_name", "channel_type"} {
		assert.NotContains(t, storedOther, key)
	}
	adminInfo, ok := storedOther["admin_info"].(map[string]any)
	require.True(t, ok)
	assert.Equal(t, []any{"101"}, adminInfo["use_channel"])

	logs, total, err := model.GetUserLogs(7, model.LogFilter{Type: model.LogTypeError, Ip: "203.0.113.42"}, 0, 10)
	require.NoError(t, err)
	require.Equal(t, int64(1), total)
	require.Len(t, logs, 1)
	assert.Equal(t, channelSnapshot.ChannelId, logs[0].ChannelId)
	assert.Equal(t, "203.0.113.42", logs[0].Ip)
	assert.Empty(t, logs[0].ChannelName)
	userOther, err := common.StrToMap(logs[0].Other)
	require.NoError(t, err)
	assert.Contains(t, userOther, "client_info")
	assert.NotContains(t, userOther, "admin_info")
	for _, key := range []string{"channel_id", "channel_name", "channel_type"} {
		assert.NotContains(t, userOther, key)
	}

	// Three separate requests: successful retry, failed retry, and a retry
	// that never got another channel. Only the first two hide the first error.
	for _, tc := range []struct {
		requestID          string
		retried, succeeded bool
	}{
		{"retry-success", true, true},
		{"retry-failed", true, false},
		{"retry-unavailable", false, false},
	} {
		t.Run(tc.requestID, func(t *testing.T) {
			ctx.Set(common.RequestIdKey, tc.requestID)
			ctx.Set("token_id", 42)
			ctx.Set("channel_id", 101)
			policy := service.RequestPolicy(ctx)
			policy.BeginAttempt(&model.Channel{Id: 101}, "default")
			service.RecordPolicyFailure(ctx, 101, apiErr, service.PolicyDecision{Action: "retry"})
			processChannelError(ctx, channelSnapshot, apiErr, nil)
			ctx.Set("channel_id", 202)
			ctx.Set("token_id", 43)
			policy.FlushPendingError(ctx, tc.retried)
			if tc.retried {
				policy.BeginAttempt(&model.Channel{Id: 202}, "default")
				if tc.succeeded {
					require.NoError(t, database.Create(&model.Log{UserId: 7, RequestId: tc.requestID, TokenId: 42, Type: model.LogTypeConsume, Quota: 25}).Error)
				} else {
					service.RecordPolicyFailure(ctx, 202, apiErr, service.PolicyDecision{Action: "stop"})
					processChannelError(ctx, types.ChannelError{ChannelId: 202}, apiErr, nil)
				}
			}
			policy.FlushPendingError(ctx, false)
			filter := model.LogFilter{RequestId: tc.requestID, Types: model.LogTypesForScope(model.LogScopeModel)}
			visible, count, err := model.GetUserLogs(7, filter, 0, 1)
			require.NoError(t, err)
			require.Len(t, visible, 1)
			assert.Equal(t, int64(1), count)
			expectedType, expectedChannel := model.LogTypeError, 101
			if tc.succeeded {
				expectedType, expectedChannel = model.LogTypeConsume, 0
			} else if tc.retried {
				expectedChannel = 202
			}
			assert.Equal(t, expectedType, visible[0].Type)
			assert.Equal(t, expectedChannel, visible[0].ChannelId)
			assert.NotContains(t, visible[0].Other, "admin_info")
			var exported []int
			require.NoError(t, model.StreamUserLogs(t.Context(), 7, filter, func(log *model.Log) error { exported = append(exported, log.Type); return nil }))
			assert.Equal(t, []int{expectedType}, exported)
			filter.Type = model.LogTypeError
			admin, all, err := model.GetAllLogs(filter, 0, 5)
			require.NoError(t, err)
			want := 1
			if tc.retried && !tc.succeeded {
				want++
			}
			require.Len(t, admin, want)
			assert.Equal(t, int64(want), all)
			assert.Equal(t, 101, admin[want-1].ChannelId)
			assert.Equal(t, 42, admin[want-1].TokenId)
			assert.Equal(t, model.LogTypeError, admin[want-1].Type)
		})
	}
	recent, err := model.GetLogByTokenId(42)
	require.NoError(t, err)
	assert.Len(t, recent, 2)
}
