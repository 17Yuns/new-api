package controller

import (
	"bytes"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	appdto "github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSyncMediaTaskRelay(t *testing.T) {
	db, _ := newAuditTestDatabase(t, "sqlite", "")
	useLogExportDatabases(t, db, db, common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	t.Setenv("LOG_SQL_DSN", "")
	require.NoError(t, model.InitLogDB())
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.Token{}, &model.Channel{}, &model.Ability{}, &model.Task{}, &model.Log{}))
	require.NoError(t, i18n.Init())
	service.InitHttpClient()
	oldPrices := ratio_setting.ModelPrice2JSONString()
	oldRetries, oldCount := common.RetryTimes, constant.CountToken
	oldBatch, oldExport := common.BatchUpdateEnabled, common.DataExportEnabled
	oldConsume, oldRemind := common.LogConsumeEnabled, common.QuotaRemindEnabled
	t.Cleanup(func() {
		common.RetryTimes, constant.CountToken = oldRetries, oldCount
		common.BatchUpdateEnabled, common.DataExportEnabled = oldBatch, oldExport
		common.LogConsumeEnabled, common.QuotaRemindEnabled = oldConsume, oldRemind
		require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(oldPrices))
	})
	common.RetryTimes, constant.CountToken = 1, false
	common.BatchUpdateEnabled, common.DataExportEnabled, common.QuotaRemindEnabled = false, false, false
	require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(`{"gpt-image-2":0.04,"whisper-1":0.04}`))

	for i, tc := range []struct {
		name                     string
		audio, fail, disableLogs bool
	}{
		{name: "image"},
		{name: "multipart transcription", audio: true},
		{name: "all attempts fail", fail: true},
		{name: "private image", disableLogs: true},
		{name: "private audio", audio: true, disableLogs: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			common.LogConsumeEnabled = !tc.disableLogs
			var attempts atomic.Int32
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				if tc.audio {
					file, _, err := r.FormFile("file")
					if !assert.NoError(t, err) {
						return
					}
					defer file.Close()
					data, err := io.ReadAll(file)
					assert.NoError(t, err)
					assert.Equal(t, "fixture audio", string(data))
					assert.Equal(t, "sample prompt", r.FormValue("prompt"))
				}
				if attempts.Add(1) == 1 || tc.fail {
					w.WriteHeader(http.StatusBadGateway)
					_, _ = io.WriteString(w, `{"error":{"message":"retry","type":"gateway_error"}}`)
					return
				}
				if tc.audio {
					_, _ = io.WriteString(w, `{"text":"sample","usage":{"total_tokens":12,"prompt_tokens":12}}`)
				} else {
					_, _ = io.WriteString(w, `{"data":[{"url":"https://example.invalid/test"}]}`)
				}
			}))
			defer upstream.Close()

			recorder := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(recorder)
			defer common.CleanupBodyStorage(c)
			var format types.RelayFormat
			var name, media string
			if tc.audio {
				var body bytes.Buffer
				form := multipart.NewWriter(&body)
				require.NoError(t, form.WriteField("model", "whisper-1"))
				require.NoError(t, form.WriteField("prompt", "sample prompt"))
				file, err := form.CreateFormFile("file", "sample.wav")
				require.NoError(t, err)
				_, err = io.WriteString(file, "fixture audio")
				require.NoError(t, err)
				require.NoError(t, form.Close())
				c.Request = httptest.NewRequest(http.MethodPost, "/v1/audio/transcriptions", &body)
				c.Request.Header.Set("Content-Type", form.FormDataContentType())
				format, name, media = types.RelayFormatOpenAIAudio, "whisper-1", constant.TaskMediaTypeAudio
			} else {
				c.Request = httptest.NewRequest(http.MethodPost, "/v1/images/generations?trace=fixture", strings.NewReader(`{"model":"gpt-image-2","prompt":"sample prompt","n":1}`))
				c.Request.Header.Set("Content-Type", "application/json")
				format, name, media = types.RelayFormatOpenAIImage, "gpt-image-2", constant.TaskMediaTypeImage
			}
			const balance = 500000
			user := model.User{Username: tc.name, AffCode: tc.name, Quota: balance}
			require.NoError(t, db.Create(&user).Error)
			token := model.Token{UserId: user.Id, Key: common.NewRequestId(), RemainQuota: balance}
			require.NoError(t, db.Create(&token).Error)
			channel := model.Channel{Type: constant.ChannelTypeOpenAI, Status: common.ChannelStatusEnabled, Name: tc.name, Key: "fixture", BaseURL: &upstream.URL, Models: name, Group: "default"}
			require.NoError(t, db.Create(&channel).Error)
			require.NoError(t, db.Create(&model.Ability{Group: "default", Model: name, Enabled: true, ChannelId: channel.Id}).Error)
			t.Cleanup(func() { assert.NoError(t, db.Where("channel_id = ?", channel.Id).Delete(&model.Ability{}).Error) })
			c.Set(common.RequestIdKey, tc.name)
			common.SetContextKey(c, constant.ContextKeyUserId, user.Id)
			common.SetContextKey(c, constant.ContextKeyUserSetting, dto.UserSetting{BillingPreference: "wallet_only"})
			common.SetContextKey(c, constant.ContextKeyUserGroup, "default")
			common.SetContextKey(c, constant.ContextKeyUsingGroup, "default")
			common.SetContextKey(c, constant.ContextKeyTokenId, token.Id)
			common.SetContextKey(c, constant.ContextKeyTokenKey, token.Key)
			common.SetContextKey(c, constant.ContextKeyOriginalModel, name)
			common.SetContextKey(c, constant.ContextKeyChannelId, i+100)
			common.SetContextKey(c, constant.ContextKeyChannelType, constant.ChannelTypeOpenAI)
			common.SetContextKey(c, constant.ContextKeyChannelBaseUrl, upstream.URL)
			Relay(c, format)

			require.EqualValues(t, 2, attempts.Load(), recorder.Body.String())
			var tasks []model.Task
			require.NoError(t, db.Where("user_id = ?", user.Id).Find(&tasks).Error)
			require.Len(t, tasks, 1)
			task := tasks[0]
			assert.Equal(t, media, task.MediaType)
			assert.Equal(t, channel.Id, task.ChannelId)
			assert.True(t, task.PrivateData.Sync)
			require.NotNil(t, task.PrivateData.Execution)
			assert.Equal(t, tc.name, task.PrivateData.Execution.RequestID)
			assert.Equal(t, c.Request.URL.Path, task.PrivateData.Execution.RequestPath)
			if tc.disableLogs {
				assert.Empty(t, task.Properties.Input)
			} else {
				assert.Equal(t, "sample prompt", task.Properties.Input)
			}
			if tc.fail {
				assert.Equal(t, http.StatusBadGateway, recorder.Code)
				assert.Equal(t, model.TaskStatus(model.TaskStatusFailure), task.Status)
				assert.Zero(t, task.Quota)
				// The failed request returns the token reservation asynchronously.
				require.Eventually(t, func() bool {
					var remaining int
					return db.Model(&token).Select("remain_quota").Scan(&remaining).Error == nil && remaining == balance
				}, 2*time.Second, 10*time.Millisecond)
			} else {
				require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())
				assert.Equal(t, model.TaskStatus(model.TaskStatusSuccess), task.Status)
				assert.Equal(t, 20000, task.Quota)
				settled, ok := common.GetContextKeyType[*model.RecordConsumeLogParams](c, constant.ContextKeyConsumeLog)
				require.True(t, ok)
				require.NotNil(t, settled)
				assert.Equal(t, settled.Quota, task.Quota)
			}
			require.NoError(t, db.First(&user, user.Id).Error)
			assert.Equal(t, balance-task.Quota, user.Quota)
			var logs []model.Log
			require.NoError(t, model.LOG_DB.Where("user_id = ? AND type = ?", user.Id, model.LogTypeConsume).Find(&logs).Error)
			if tc.fail || tc.disableLogs {
				assert.Empty(t, logs)
			} else {
				require.Len(t, logs, 1)
				assert.Equal(t, task.Quota, logs[0].Quota)
			}
		})
	}
}

func TestTaskLogDTOSeparatesUserAdminAndRootDetails(t *testing.T) {
	task := &model.Task{
		TaskID:   "task_public",
		Platform: "document-parser",
		PrivateData: model.TaskPrivateData{
			Key:            "channel-secret-canary",
			UpstreamTaskID: "upstream-private",
			NodeName:       "node-a",
			Execution: &model.TaskExecutionSnapshot{
				RequestID:   "request-public",
				RequestPath: "/v1/documents",
				TaskPlugin: &model.TaskPluginSnapshot{
					Key:     "document-parser",
					Name:    "Document Parser",
					Version: "1.2.3",
					Author: &model.TaskPluginAuthorSnapshot{
						Name: "Community Author",
						URL:  "https://plugins.example/author",
					},
					APIVersion: 1,
					Generation: 42,
				},
			},
		},
	}

	userView := tasksToDto([]*model.Task{task}, false, common.RoleCommonUser)[0]
	assert.Nil(t, userView.AdminInfo)
	assert.Nil(t, userView.RootInfo)

	adminView := tasksToDto([]*model.Task{task}, false, common.RoleAdminUser)[0]
	require.NotNil(t, adminView.AdminInfo)
	require.NotNil(t, adminView.AdminInfo.TaskPlugin)
	assert.Equal(t, "document-parser", adminView.AdminInfo.TaskPlugin.Key)
	assert.Equal(t, "Document Parser", adminView.AdminInfo.TaskPlugin.Name)
	assert.Equal(t, "1.2.3", adminView.AdminInfo.TaskPlugin.Version)
	require.NotNil(t, adminView.AdminInfo.TaskPlugin.Author)
	assert.Equal(t, "Community Author", adminView.AdminInfo.TaskPlugin.Author.Name)
	assert.Equal(t, "https://plugins.example/author", adminView.AdminInfo.TaskPlugin.Author.URL)
	assert.Equal(t, "request-public", adminView.AdminInfo.RequestID)
	assert.Equal(t, "/v1/documents", adminView.AdminInfo.RequestPath)
	assert.Nil(t, adminView.RootInfo)

	rootView := tasksToDto([]*model.Task{task}, false, common.RoleRootUser)[0]
	require.NotNil(t, rootView.AdminInfo)
	require.NotNil(t, rootView.RootInfo)
	require.NotNil(t, rootView.RootInfo.TaskPlugin)
	assert.Equal(t, 1, rootView.RootInfo.TaskPlugin.APIVersion)
	assert.Equal(t, uint64(42), rootView.RootInfo.TaskPlugin.Generation)
	assert.Equal(t, "upstream-private", rootView.RootInfo.UpstreamTaskID)
	assert.Equal(t, "node-a", rootView.RootInfo.NodeName)

	adminJSON, err := common.Marshal(adminView)
	require.NoError(t, err)
	assert.NotContains(t, string(adminJSON), "channel-secret-canary")
	assert.NotContains(t, string(adminJSON), "upstream-private")

	rootJSON, err := common.Marshal(rootView)
	require.NoError(t, err)
	assert.NotContains(t, string(rootJSON), "channel-secret-canary")
	assert.Contains(t, string(rootJSON), "upstream-private")
}

func TestTaskLogDTODoesNotInventHistoricalPluginProvenance(t *testing.T) {
	task := &model.Task{
		TaskID:   "task_without_snapshot",
		Platform: "document-parser",
	}

	adminView := tasksToDto([]*model.Task{task}, false, common.RoleAdminUser)[0]

	assert.Nil(t, adminView.AdminInfo)
	assert.Nil(t, adminView.RootInfo)
}

func TestTaskLogDTOReplacesLegacyVideoURLWithAvailabilityFlag(t *testing.T) {
	task := &model.Task{
		TaskID:     "task_legacy_video",
		Platform:   "jimeng",
		Action:     constant.TaskActionTextToVideo,
		Status:     model.TaskStatusSuccess,
		FailReason: "https://private-upstream.invalid/video.mp4?signature=secret",
	}

	view := tasksToDto([]*model.Task{task}, false, common.RoleCommonUser)[0]
	assert.True(t, view.LegacyVideoAvailable)
	assert.Empty(t, view.ResultURL)
	assert.Empty(t, view.FailReason)
	encoded, err := common.Marshal(view)
	require.NoError(t, err)
	assert.NotContains(t, string(encoded), "private-upstream.invalid")
	assert.NotContains(t, string(encoded), "result_url")
	assert.Contains(t, string(encoded), "legacy_video_available")
}

func TestTaskLogDTOKeepsFailureReasonAndDoesNotMarkPluginTaskLegacy(t *testing.T) {
	failed := &model.Task{
		TaskID:     "task_failed",
		Platform:   "jimeng",
		Action:     constant.TaskActionTextToVideo,
		Status:     model.TaskStatusFailure,
		FailReason: "provider rejected the request",
	}
	failedView := tasksToDto([]*model.Task{failed}, false, common.RoleCommonUser)[0]
	assert.Equal(t, "provider rejected the request", failedView.FailReason)
	assert.False(t, failedView.LegacyVideoAvailable)

	pluginTask := &model.Task{
		TaskID:     "task_plugin_video",
		Platform:   "community-video",
		Action:     constant.TaskActionTextToVideo,
		Status:     model.TaskStatusSuccess,
		FailReason: "https://stale-upstream.invalid/plugin-video.mp4",
		PrivateData: model.TaskPrivateData{
			ResultURL: "https://private-upstream.invalid/plugin-video.mp4",
			Execution: &model.TaskExecutionSnapshot{
				TaskPlugin: &model.TaskPluginSnapshot{Key: "community-video"},
			},
		},
	}
	pluginView := tasksToDto([]*model.Task{pluginTask}, false, common.RoleCommonUser)[0]
	assert.False(t, pluginView.LegacyVideoAvailable)
	assert.Empty(t, pluginView.ResultURL)
	assert.Empty(t, pluginView.FailReason)
	assert.Equal(t, constant.TaskMediaTypeVideo, pluginView.MediaType)
	assert.False(t, pluginView.Sync)
}

func TestTaskLogDTOClassifiesSyncMediaAndQueryScopes(t *testing.T) {
	syncImage := &model.Task{
		TaskID:    "task_sync_image",
		Platform:  "openai",
		Action:    constant.TaskActionImageGeneration,
		MediaType: constant.TaskMediaTypeImage,
		Status:    model.TaskStatusSuccess,
		PrivateData: model.TaskPrivateData{
			Sync:            true,
			ResultDiscarded: true,
		},
	}
	view := tasksToDto([]*model.Task{syncImage}, false, common.RoleCommonUser)[0]
	assert.Equal(t, constant.TaskMediaTypeImage, view.MediaType)
	assert.True(t, view.Sync)
	assert.True(t, view.ResultDiscarded)

	gin.SetMode(gin.TestMode)
	for _, tc := range []struct {
		name      string
		query     string
		wantTypes []int
		wantType  int
		wantEmpty bool
	}{
		{name: "model scope default", query: "/api/log?scope=model", wantTypes: []int{model.LogTypeConsume, model.LogTypeError, model.LogTypeRefund}},
		{name: "model scope valid type", query: "/api/log?scope=model&type=2", wantType: model.LogTypeConsume},
		{name: "model scope rejects topup", query: "/api/log?scope=model&type=1", wantType: model.LogTypeTopup, wantEmpty: true},
		{name: "billing scope default", query: "/api/log?scope=billing", wantTypes: []int{model.LogTypeTopup, model.LogTypeSystem, model.LogTypeRefund}},
		{name: "billing scope rejects consume", query: "/api/log?scope=billing&type=2", wantType: model.LogTypeConsume, wantEmpty: true},
		{name: "unscoped legacy query", query: "/api/log?type=1", wantType: model.LogTypeTopup},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(rec)
			c.Request = httptest.NewRequest(http.MethodGet, tc.query, nil)
			filter := logFilterFromQuery(c, false)
			assert.Equal(t, tc.wantType, filter.Type)
			assert.Equal(t, tc.wantTypes, filter.Types)
			assert.Equal(t, tc.wantEmpty, filter.EmptyResult)
		})
	}
}

func TestMediaTasksEndpointMergesMidjourneyWithRoleIsolation(t *testing.T) {
	db, _ := newAuditTestDatabase(t, "sqlite", "")
	useLogExportDatabases(t, db, db, common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.Task{}, &model.Midjourney{}))

	oldForward := setting.MjForwardUrlEnabled
	oldAddr := system_setting.ServerAddress
	t.Cleanup(func() {
		setting.MjForwardUrlEnabled = oldForward
		system_setting.ServerAddress = oldAddr
	})
	setting.MjForwardUrlEnabled = true
	system_setting.ServerAddress = "https://gateway.example"

	alice := model.User{Username: "alice", AffCode: "alice"}
	bob := model.User{Username: "bob", AffCode: "bob"}
	require.NoError(t, db.Create(&alice).Error)
	require.NoError(t, db.Create(&bob).Error)

	require.NoError(t, (&model.Task{
		TaskID:     "task_sync_1",
		Platform:   "openai",
		UserId:     alice.Id,
		ChannelId:  3,
		Action:     constant.TaskActionImageGeneration,
		Status:     model.TaskStatusSuccess,
		SubmitTime: 1_700_001_000,
		Progress:   "100%",
		PrivateData: model.TaskPrivateData{
			Sync:            true,
			ResultDiscarded: true,
		},
	}).Insert())
	require.NoError(t, db.Create([]model.Midjourney{
		{
			UserId:      alice.Id,
			ChannelId:   5,
			Code:        1,
			Action:      constant.MjActionImagine,
			MjId:        "mj_alice_img",
			Status:      "SUCCESS",
			Progress:    "100%",
			SubmitTime:  1_700_001_100_456,
			StartTime:   1_700_001_101_000,
			FinishTime:  1_700_001_120_000,
			Prompt:      "mountain sunrise",
			PromptEn:    "mountain sunrise",
			Description: "Submit success",
			ImageUrl:    "https://upstream.invalid/alice.png",
		},
		{
			UserId:     alice.Id,
			ChannelId:  5,
			Code:       0,
			Action:     constant.MjActionVideo,
			MjId:       "mj_alice_vid",
			Status:     "FAILURE",
			Progress:   "100%",
			SubmitTime: 1_700_001_200_000,
			VideoUrl:   "https://upstream.invalid/primary.mp4",
			VideoUrls:  `[{"url":"https://upstream.invalid/clip1.mp4"},{"url":"https://upstream.invalid/clip1.mp4"},{"url":"https://upstream.invalid/clip2.mp4"}]`,
			FailReason: "upstream failed",
		},
		{
			UserId:     bob.Id,
			ChannelId:  8,
			Code:       1,
			Action:     constant.MjActionImagine,
			MjId:       "mj_bob_img",
			Status:     "SUCCESS",
			Progress:   "100%",
			SubmitTime: 1_700_001_300_000,
			ImageUrl:   "https://upstream.invalid/bob.png",
		},
	}).Error)

	gin.SetMode(gin.TestMode)

	// User endpoint returns Alice's merged tasks + Midjourney rows in seconds, without leaking Bob or admin fields.
	userRec := httptest.NewRecorder()
	userCtx, _ := gin.CreateTestContext(userRec)
	userCtx.Set("id", alice.Id)
	userCtx.Request = httptest.NewRequest(http.MethodGet, "/api/task/self?p=1&page_size=10", nil)
	GetUserTask(userCtx)
	require.Equal(t, http.StatusOK, userRec.Code)

	var userResp struct {
		Success bool `json:"success"`
		Data    struct {
			Total int              `json:"total"`
			Items []appdto.TaskDto `json:"items"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(userRec.Body.Bytes(), &userResp))
	require.True(t, userResp.Success)
	assert.Equal(t, 3, userResp.Data.Total)
	require.Len(t, userResp.Data.Items, 3)

	assert.Equal(t, "mj_alice_vid", userResp.Data.Items[0].TaskID)
	assert.Equal(t, "mjproxy", userResp.Data.Items[0].Source)
	assert.Equal(t, constant.TaskMediaTypeVideo, userResp.Data.Items[0].MediaType)
	assert.Empty(t, userResp.Data.Items[0].ImageURL) // empty image must not be rewritten when MjForwardUrlEnabled=true
	assert.Equal(t, []string{"https://upstream.invalid/clip1.mp4", "https://upstream.invalid/clip2.mp4"}, userResp.Data.Items[0].VideoURLs)
	assert.Zero(t, userResp.Data.Items[0].ChannelId)
	assert.Nil(t, userResp.Data.Items[0].SubmitCode)

	assert.Equal(t, "mj_alice_img", userResp.Data.Items[1].TaskID)
	assert.EqualValues(t, 1_700_001_100, userResp.Data.Items[1].SubmitTime)
	assert.EqualValues(t, 1_700_001_120, userResp.Data.Items[1].FinishTime)
	assert.Equal(t, "https://gateway.example/mj/image/mj_alice_img", userResp.Data.Items[1].ImageURL)
	assert.Equal(t, "mountain sunrise", userResp.Data.Items[1].Prompt)
	assert.Zero(t, userResp.Data.Items[1].ChannelId)
	assert.Nil(t, userResp.Data.Items[1].SubmitCode)

	assert.Equal(t, "task_sync_1", userResp.Data.Items[2].TaskID)
	assert.Empty(t, userResp.Data.Items[2].Source)
	assert.True(t, userResp.Data.Items[2].Sync)

	// Admin endpoint sees all users, usernames, channel IDs, and submit codes (including zero code).
	adminRec := httptest.NewRecorder()
	adminCtx, _ := gin.CreateTestContext(adminRec)
	adminCtx.Set("role", common.RoleAdminUser)
	adminCtx.Request = httptest.NewRequest(http.MethodGet, "/api/task?p=1&page_size=10", nil)
	GetAllTask(adminCtx)
	require.Equal(t, http.StatusOK, adminRec.Code)

	var adminResp struct {
		Success bool `json:"success"`
		Data    struct {
			Total int              `json:"total"`
			Items []appdto.TaskDto `json:"items"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(adminRec.Body.Bytes(), &adminResp))
	require.True(t, adminResp.Success)
	assert.Equal(t, 4, adminResp.Data.Total)
	require.Len(t, adminResp.Data.Items, 4)

	assert.Equal(t, "mj_bob_img", adminResp.Data.Items[0].TaskID)
	assert.Equal(t, "bob", adminResp.Data.Items[0].Username)
	assert.Equal(t, 8, adminResp.Data.Items[0].ChannelId)
	require.NotNil(t, adminResp.Data.Items[0].SubmitCode)
	assert.Equal(t, 1, *adminResp.Data.Items[0].SubmitCode)

	assert.Equal(t, "mj_alice_vid", adminResp.Data.Items[1].TaskID)
	assert.Equal(t, "alice", adminResp.Data.Items[1].Username)
	assert.Equal(t, 5, adminResp.Data.Items[1].ChannelId)
	require.NotNil(t, adminResp.Data.Items[1].SubmitCode)
	assert.Equal(t, 0, *adminResp.Data.Items[1].SubmitCode)
}
