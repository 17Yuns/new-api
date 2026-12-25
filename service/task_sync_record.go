package service

import (
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/gin-gonic/gin"
)

const maxSyncTaskInputRunes = 500

// TrackSyncMediaTask remembers the last upstream attempt. A retry replaces
// this snapshot, while a later channel selection error leaves it intact.
func TrackSyncMediaTask(c *gin.Context, info *relaycommon.RelayInfo, action, input string) {
	if info.UserId <= 0 {
		return
	}
	startTime := info.StartTime.Unix()
	if info.StartTime.IsZero() {
		startTime = time.Now().Unix()
	}
	platform := strings.ToLower(strings.TrimSpace(constant.ChannelTypeNames[info.ChannelType]))
	if platform == "" {
		platform = "sync"
	}
	path := info.RequestURLPath
	if path == "" {
		path = c.Request.URL.Path
	}
	path, _, _ = strings.Cut(path, "?")

	if !common.LogConsumeEnabled {
		input = ""
	} else {
		input = strings.TrimSpace(input)
		count := 0
		for offset := range input {
			if count == maxSyncTaskInputRunes {
				input = input[:offset]
				break
			}
			count++
		}
	}

	common.SetContextKey(c, constant.ContextKeySyncMediaTask, &model.Task{
		CreatedAt:  startTime,
		Platform:   constant.TaskPlatform(platform[:min(len(platform), 30)]),
		UserId:     info.UserId,
		Group:      info.UsingGroup,
		ChannelId:  info.ChannelId,
		Action:     action,
		SubmitTime: startTime,
		StartTime:  startTime,
		Properties: model.Properties{
			Input:             input,
			OriginModelName:   info.OriginModelName,
			UpstreamModelName: info.UpstreamModelName,
		},
		PrivateData: model.TaskPrivateData{
			ResultDiscarded: true,
			Sync:            true,
			NodeName:        common.NodeName,
			Execution: &model.TaskExecutionSnapshot{
				RequestID:   c.GetString(common.RequestIdKey),
				RequestPath: path,
			},
		},
	})
}

// RecordSyncMediaTask runs once after the request's retry and billing decisions.
// Only the settled consume log is authoritative, never a pre-consumption estimate.
func RecordSyncMediaTask(c *gin.Context, apiErr *types.NewAPIError) {
	task, ok := common.GetContextKeyType[*model.Task](c, constant.ContextKeySyncMediaTask)
	if !ok || task == nil || model.DB == nil {
		return
	}
	task.TaskID = model.GenerateTaskID()
	task.FinishTime = time.Now().Unix()
	task.Progress = "100%"
	task.Status = model.TaskStatusSuccess
	if apiErr != nil {
		task.Status = model.TaskStatusFailure
		task.FailReason = common.PublicErrorText(strings.TrimSpace(apiErr.Error()))
	} else if settled, ok := common.GetContextKeyType[*model.RecordConsumeLogParams](c, constant.ContextKeyConsumeLog); ok && settled != nil {
		task.Quota = settled.Quota
	}
	if err := task.Insert(); err != nil {
		logger.LogWarn(c.Request.Context(), common.LogText("failed to record sync media task: %s", err.Error()))
	}
}
