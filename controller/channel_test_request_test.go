package controller

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relay/channel"
	"github.com/QuantumNous/new-api/relay/channel/ali"
	"github.com/QuantumNous/new-api/relay/channel/baidu_v2"
	"github.com/QuantumNous/new-api/relay/channel/cloudflare"
	"github.com/QuantumNous/new-api/relay/channel/deepseek"
	"github.com/QuantumNous/new-api/relay/channel/minimax"
	"github.com/QuantumNous/new-api/relay/channel/openai"
	"github.com/QuantumNous/new-api/relay/channel/vertex"
	"github.com/QuantumNous/new-api/relay/channel/volcengine"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/model_setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/lo"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func convertChatCompatibilityRequest(t *testing.T, request *dto.GeneralOpenAIRequest, channelType int, mapping map[string]string) []byte {
	t.Helper()
	oldMode := gin.Mode()
	gin.SetMode(gin.TestMode)
	t.Cleanup(func() { gin.SetMode(oldMode) })
	settings := model_setting.GetGlobalSettings()
	oldPassThrough, oldBlacklist := settings.PassThroughRequestEnabled, settings.ThinkingModelBlacklist
	oldEffortTailModels := settings.EffortTailModelIDs
	settings.PassThroughRequestEnabled = false
	settings.ThinkingModelBlacklist = nil
	settings.EffortTailModelIDs = []string{"gpt-5.1-codex-max"}
	t.Cleanup(func() {
		settings.PassThroughRequestEnabled = oldPassThrough
		settings.ThinkingModelBlacklist = oldBlacklist
		settings.EffortTailModelIDs = oldEffortTailModels
	})

	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest("POST", "/v1/chat/completions", nil)
	if mapping != nil {
		encoded, err := common.Marshal(mapping)
		require.NoError(t, err)
		c.Set("model_mapping", string(encoded))
	}
	info := &relaycommon.RelayInfo{
		OriginModelName: request.Model,
		Request:         request,
		RelayFormat:     types.RelayFormatOpenAI,
		IsStream:        request.IsStream(nil),
		ChannelMeta: &relaycommon.ChannelMeta{
			ChannelType:          channelType,
			UpstreamModelName:    request.Model,
			SupportStreamOptions: true,
		},
	}
	require.NoError(t, helper.ModelMappedHelper(c, info, request))
	require.NoError(t, helper.ApplyReasoningModelSuffix(c, info, request))
	var converted any
	var err error
	if channelType == constant.ChannelTypeAli {
		converted, err = (&ali.Adaptor{}).ConvertOpenAIRequest(c, info, request)
	} else {
		converted, err = (&openai.Adaptor{}).ConvertOpenAIRequest(c, info, request)
	}
	require.NoError(t, err)
	encoded, err := common.Marshal(converted)
	require.NoError(t, err)
	return encoded
}

func TestChannelTestOpenAIChatCompatibility(t *testing.T) {
	for _, tt := range []struct {
		name        string
		model       string
		upstream    string
		endpoint    string
		channelType int
		stream      bool
		wantLimit   string
	}{
		{name: "Bedrock global", model: "bedrock-model", upstream: "global.openai.gpt-6.1-sol", channelType: constant.ChannelTypeOpenAI, wantLimit: "max_completion_tokens"},
		{name: "Bedrock US", model: "us.openai.gpt-5.4", upstream: "us.openai.gpt-5.4", channelType: constant.ChannelTypeOpenAI, wantLimit: "max_completion_tokens"},
		{name: "Bedrock direct", model: "openai.gpt-5", upstream: "openai.gpt-5", channelType: constant.ChannelTypeOpenAI, wantLimit: "max_completion_tokens"},
		{name: "foreign namespace", model: "test.openai.gpt-5", upstream: "test.openai.gpt-5", channelType: constant.ChannelTypeOpenAI, wantLimit: "max_tokens"},
		{name: "GPT6 automatic", model: "gpt-6-astra", upstream: "gpt-6-astra", channelType: constant.ChannelTypeOpenAI, wantLimit: "max_completion_tokens"},
		{name: "GPT6 explicit Azure stream", model: "gpt-6-astra", upstream: "gpt-6-astra", endpoint: string(constant.EndpointTypeOpenAI), channelType: constant.ChannelTypeAzure, stream: true, wantLimit: "max_completion_tokens"},
		{name: "GPT6 sol", model: "gpt-6-sol", upstream: "gpt-6-sol", channelType: constant.ChannelTypeOpenAI, wantLimit: "max_completion_tokens"},
		{name: "GPT6 luna", model: "gpt-6-luna", upstream: "gpt-6-luna", channelType: constant.ChannelTypeOpenAI, wantLimit: "max_completion_tokens"},
		{name: "GPT6.1 sol", model: "gpt-6.1-sol", upstream: "gpt-6.1-sol", channelType: constant.ChannelTypeOpenAI, wantLimit: "max_completion_tokens"},
		{name: "GPT6.1 terra", model: "gpt-6.1-terra", upstream: "gpt-6.1-terra", channelType: constant.ChannelTypeOpenAI, wantLimit: "max_completion_tokens"},
		{name: "GPT6.2 astra", model: "gpt-6.2-astra", upstream: "gpt-6.2-astra", channelType: constant.ChannelTypeOpenAI, wantLimit: "max_completion_tokens"},
		{name: "GPT6.3 astra", model: "gpt-6.3-astra", upstream: "gpt-6.3-astra", channelType: constant.ChannelTypeOpenAI, wantLimit: "max_completion_tokens"},
		{name: "alias maps to GPT6", model: "customer-model", upstream: "gpt-6-astra", channelType: constant.ChannelTypeOpenAI, wantLimit: "max_completion_tokens"},
		{name: "GPT5 alias maps to Qwen", model: "gpt-5.6-luna", upstream: "qwen-turbo", channelType: constant.ChannelTypeAli, wantLimit: "max_tokens"},
		{name: "GPT5 stream", model: "gpt-5.6-luna", upstream: "gpt-5.6-luna", channelType: constant.ChannelTypeOpenAI, stream: true, wantLimit: "max_completion_tokens"},
		{name: "GPT4 explicit", model: "gpt-4.1", upstream: "gpt-4.1", endpoint: string(constant.EndpointTypeOpenAI), channelType: constant.ChannelTypeOpenAI, wantLimit: "max_tokens"},
		{name: "o series", model: "o3-mini", upstream: "o3-mini", channelType: constant.ChannelTypeAzure, wantLimit: "max_completion_tokens"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			request, ok := buildTestRequest(tt.model, tt.endpoint, tt.upstream, tt.stream).(*dto.GeneralOpenAIRequest)
			require.True(t, ok)
			encoded := convertChatCompatibilityRequest(t, request, tt.channelType, map[string]string{tt.model: tt.upstream})
			want := map[string]any{
				"model":      tt.upstream,
				"messages":   []dto.Message{{Role: "user", Content: "hi"}},
				"stream":     tt.stream,
				tt.wantLimit: 16,
			}
			if tt.stream {
				want["stream_options"] = map[string]any{"include_usage": true}
			}
			wantJSON, err := common.Marshal(want)
			require.NoError(t, err)
			assert.JSONEq(t, string(wantJSON), string(encoded))
		})
	}
}

func TestOpenAIChatSamplingCompatibility(t *testing.T) {
	const sampling = `{"temperature":0.2,"top_p":0.8,"logprobs":true,"top_logprobs":5}`
	for _, tt := range []struct {
		name       string
		model      string
		effort     string
		reasoning  string
		mapping    map[string]string
		zeroValues bool
		wantModel  string
		wantEffort string
		wantRole   string
		wantParams string
	}{
		{name: "GPT5.1 explicit none", model: "gpt-5.1", effort: "none", wantEffort: "none", wantRole: "developer", wantParams: sampling},
		{name: "GPT5.2 default none", model: "gpt-5.2", wantRole: "developer", wantParams: sampling},
		{name: "GPT5.2 dated snapshot", model: "gpt-5.2-2025-12-11", wantRole: "developer", wantParams: sampling},
		{name: "GPT5.4 reasoning", model: "gpt-5.4", effort: "high", wantEffort: "high", wantRole: "developer", wantParams: `{}`},
		{name: "GPT5.4 snapshot none", model: "gpt-5.4-2026-03-05", effort: "none", wantEffort: "none", wantRole: "developer", wantParams: sampling},
		{name: "explicit zero values", model: "gpt-5.4", effort: "none", zeroValues: true, wantEffort: "none", wantRole: "developer", wantParams: `{"temperature":0,"top_p":0,"logprobs":false}`},
		{name: "GPT5 original", model: "gpt-5", wantRole: "developer", wantParams: `{}`},
		{name: "GPT5.6 existing policy", model: "gpt-5.6-luna", wantRole: "developer", wantParams: `{}`},
		{name: "pro variant", model: "gpt-5.2-pro-2025-12-11", wantRole: "developer", wantParams: `{}`},
		{name: "chat variant", model: "gpt-5.2-chat-latest", wantRole: "developer", wantParams: `{}`},
		{name: "codex model name keeps max", model: "gpt-5.1-codex-max", wantRole: "developer", wantParams: `{}`},
		{name: "GPT6", model: "gpt-6-astra", wantRole: "developer", wantParams: `{}`},
		{name: "GPT6 snapshot", model: "gpt-6-astra-2026-09-03", wantRole: "developer", wantParams: `{}`},
		{name: "GPT6 effort suffix", model: "gpt-6-astra-high", wantModel: "gpt-6-astra", wantEffort: "high", wantRole: "developer", wantParams: `{}`},
		{name: "GPT6 sol none keeps sampling", model: "gpt-6-sol", wantRole: "developer", wantParams: sampling},
		{name: "GPT6 luna effort drops sampling", model: "gpt-6-luna-high", wantModel: "gpt-6-luna", wantEffort: "high", wantRole: "developer", wantParams: `{}`},
		{name: "GPT6.1 sol drops sampling", model: "gpt-6.1-sol", wantRole: "developer", wantParams: `{}`},
		{name: "GPT6.1 terra default drops sampling", model: "gpt-6.1-terra", wantRole: "developer", wantParams: `{}`},
		{name: "GPT6.1 terra none keeps sampling", model: "gpt-6.1-terra", effort: "none", wantEffort: "none", wantRole: "developer", wantParams: sampling},
		{name: "GPT6.2 sol drops sampling", model: "gpt-6.2-sol", wantRole: "developer", wantParams: `{}`},
		{name: "GPT6.3 astra drops sampling", model: "gpt-6.3-astra", wantRole: "developer", wantParams: `{}`},
		{name: "none effort suffix", model: "gpt-5.2-none", wantModel: "gpt-5.2", wantEffort: "none", wantRole: "developer", wantParams: sampling},
		{name: "modifier overrides explicit effort", model: "gpt-5.2@thinking:off", effort: "high", wantModel: "gpt-5.2", wantEffort: "none", wantRole: "developer", wantParams: sampling},
		{name: "mapped modifier wins", model: "customer-model@thinking:off", mapping: map[string]string{"customer-model": "gpt-5.2@effort:high"}, wantModel: "gpt-5.2", wantEffort: "high", wantRole: "developer", wantParams: `{}`},
		{name: "nested reasoning disabled", model: "gpt-5.2", reasoning: `{"enabled":false}`, wantEffort: "none", wantRole: "developer", wantParams: sampling},
		{name: "o1 mini role exception", model: "o1-mini", wantRole: "system", wantParams: `{"top_p":0.8,"logprobs":true,"top_logprobs":5}`},
		{name: "GPT4 unchanged", model: "gpt-4.1", wantRole: "system", wantParams: sampling},
		{name: "future model unchanged", model: "gpt-7", wantRole: "system", wantParams: sampling},
	} {
		t.Run(tt.name, func(t *testing.T) {
			request := &dto.GeneralOpenAIRequest{
				Model: tt.model,
				Messages: []dto.Message{
					{Role: "system", Content: "first instruction"},
					{Role: "system", Content: "second instruction"},
					{Role: "user", Content: "hi"},
				},
				ReasoningEffort: tt.effort,
			}
			require.NoError(t, common.UnmarshalJsonStr(sampling, request))
			if tt.reasoning != "" {
				request.Reasoning = []byte(tt.reasoning)
			}
			if tt.zeroValues {
				request.Temperature = lo.ToPtr(0.0)
				request.TopP = lo.ToPtr(0.0)
				request.LogProbs = lo.ToPtr(false)
				request.TopLogProbs = nil
			}
			encoded := convertChatCompatibilityRequest(t, request, constant.ChannelTypeOpenAI, tt.mapping)
			var want map[string]any
			require.NoError(t, common.UnmarshalJsonStr(tt.wantParams, &want))
			want["model"] = tt.model
			if tt.wantModel != "" {
				want["model"] = tt.wantModel
			}
			want["messages"] = []dto.Message{
				{Role: tt.wantRole, Content: "first instruction"},
				{Role: "system", Content: "second instruction"},
				{Role: "user", Content: "hi"},
			}
			if tt.wantEffort != "" {
				want["reasoning_effort"] = tt.wantEffort
			}
			wantJSON, err := common.Marshal(want)
			require.NoError(t, err)
			assert.JSONEq(t, string(wantJSON), string(encoded))
		})
	}
}

func TestOpenAIChatTokenLimitCompatibility(t *testing.T) {
	for _, modelName := range []string{"gpt-5", "o3-mini", "gpt-6-astra"} {
		for _, tt := range []struct {
			name  string
			input string
			want  string
		}{
			{name: "omitted", input: `{}`, want: `{}`},
			{name: "legacy only", input: `{"max_tokens":100}`, want: `{"max_completion_tokens":100}`},
			{name: "completion only", input: `{"max_completion_tokens":50}`, want: `{"max_completion_tokens":50}`},
			{name: "both positive stay present", input: `{"max_tokens":100,"max_completion_tokens":50}`, want: `{"max_tokens":100,"max_completion_tokens":50}`},
			{name: "zero completion falls back", input: `{"max_tokens":100,"max_completion_tokens":0}`, want: `{"max_completion_tokens":100}`},
			{name: "legacy zero stays present", input: `{"max_tokens":0}`, want: `{"max_tokens":0}`},
			{name: "completion zero stays present", input: `{"max_completion_tokens":0}`, want: `{"max_completion_tokens":0}`},
			{name: "both zero stay present", input: `{"max_tokens":0,"max_completion_tokens":0}`, want: `{"max_tokens":0,"max_completion_tokens":0}`},
		} {
			t.Run(modelName+"/"+tt.name, func(t *testing.T) {
				request := &dto.GeneralOpenAIRequest{Model: modelName, Messages: []dto.Message{{Role: "user", Content: "hi"}}}
				require.NoError(t, common.UnmarshalJsonStr(tt.input, request))
				encoded := convertChatCompatibilityRequest(t, request, constant.ChannelTypeOpenAI, nil)
				want := dto.GeneralOpenAIRequest{Model: modelName, Messages: []dto.Message{{Role: "user", Content: "hi"}}}
				require.NoError(t, common.UnmarshalJsonStr(tt.want, &want))
				wantJSON, err := common.Marshal(want)
				require.NoError(t, err)
				assert.JSONEq(t, string(wantJSON), string(encoded))
			})
		}
	}
}

func TestDirectOpenAIResponsesKeepsExistingParameters(t *testing.T) {
	const body = `{"model":"gpt-6-astra","input":"hi","max_output_tokens":100,"temperature":0.2,"top_p":0.8,"top_logprobs":5,"include":["message.output_text.logprobs"],"reasoning":{"effort":"high"}}`
	var request dto.OpenAIResponsesRequest
	require.NoError(t, common.UnmarshalJsonStr(body, &request))
	info := &relaycommon.RelayInfo{
		OriginModelName: "gpt-6-astra",
		RelayFormat:     types.RelayFormatOpenAIResponses,
		ChannelMeta: &relaycommon.ChannelMeta{
			ChannelType:       constant.ChannelTypeOpenAI,
			UpstreamModelName: "gpt-6-astra",
		},
	}
	converted, err := (&openai.Adaptor{}).ConvertOpenAIResponsesRequest(nil, info, request)
	require.NoError(t, err)
	encoded, err := common.Marshal(converted)
	require.NoError(t, err)
	assert.JSONEq(t, body, string(encoded))
}

func TestCloudflareEmbeddingResponseCompatibility(t *testing.T) {
	tests := []struct {
		name        string
		body        string
		forceFormat bool
		wantTokens  int
	}{
		{
			name:       "single embedding preserves upstream usage",
			body:       `{"object":"list","data":[{"object":"embedding","index":0,"embedding":[0.1,-0.2]}],"model":"@cf/baai/bge-large-en-v1.5","usage":{"prompt_tokens":8,"total_tokens":8}}`,
			wantTokens: 8,
		},
		{
			name:        "batch embeddings survive force format",
			body:        `{"object":"list","data":[{"object":"embedding","index":0,"embedding":[0.1,-0.2]},{"object":"embedding","index":1,"embedding":[0.3,0.4]}],"model":"@cf/baai/bge-large-en-v1.5","usage":{"prompt_tokens":16,"total_tokens":16},"extra":"preserved"}`,
			forceFormat: true,
			wantTokens:  16,
		},
		{
			name:       "base64 embedding is forwarded unchanged",
			body:       `{"object":"list","data":[{"object":"embedding","index":0,"embedding":"zczMPc3MTL4="}],"model":"@cf/baai/bge-large-en-v1.5","usage":{"prompt_tokens":5,"total_tokens":5}}`,
			wantTokens: 5,
		},
		{
			name:        "missing usage falls back to input estimate",
			body:        `{"object":"list","data":[{"object":"embedding","index":0,"embedding":[0.1,-0.2]}],"model":"@cf/baai/bge-large-en-v1.5"}`,
			forceFormat: true,
			wantTokens:  99,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			w := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(w)
			c.Request = httptest.NewRequest(http.MethodPost, "/v1/embeddings", nil)
			info := &relaycommon.RelayInfo{
				RelayMode:   relayconstant.RelayModeEmbeddings,
				RelayFormat: types.RelayFormatEmbedding,
				ChannelMeta: &relaycommon.ChannelMeta{
					ChannelType:       constant.ChannelCloudflare,
					UpstreamModelName: "@cf/baai/bge-large-en-v1.5",
					ChannelSetting:    dto.ChannelSettings{ForceFormat: tt.forceFormat},
				},
			}
			info.SetEstimatePromptTokens(99)
			resp := &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(tt.body)),
			}

			usage, apiErr := (&cloudflare.Adaptor{}).DoResponse(c, resp, info)
			require.Nil(t, apiErr)
			require.IsType(t, &dto.Usage{}, usage)
			assert.Equal(t, &dto.Usage{PromptTokens: tt.wantTokens, TotalTokens: tt.wantTokens}, usage)
			assert.Equal(t, http.StatusOK, w.Code)
			assert.Equal(t, "application/json", w.Header().Get("Content-Type"))
			assert.JSONEq(t, tt.body, w.Body.String())
		})
	}
}

func TestChannelAutoEndpointResponsesPolicy(t *testing.T) {
	userID := setupChannelCreateTest(t)
	previousRatios := ratio_setting.ModelRatio2JSONString()
	t.Cleanup(func() { require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(previousRatios)) })
	require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(`{"gpt-4o-mini":1,"gpt-4o":1}`))
	settings := model_setting.GetGlobalSettings()
	old := *settings
	fetch := system_setting.GetFetchSetting()
	priorFetch := *fetch
	t.Cleanup(func() {
		*settings = old
		*fetch = priorFetch
	})
	fetch.AllowPrivateIp = true
	fetch.AllowedPorts = []string{"1-65535"}
	service.InitHttpClient()
	settings.ChatCompletionsToResponsesPolicy = model_setting.ChatCompletionsToResponsesPolicy{
		Enabled: true, ChannelIDs: []int{7}, ModelPatterns: []string{"^gpt-4o-mini$"},
	}
	for _, tc := range []struct {
		name                    string
		id                      int
		model, endpoint         string
		globalPass, channelPass bool
		path                    string
	}{
		{"matching policy", 7, "gpt-4o-mini", "", false, false, "/v1/responses"},
		{"manual Responses", 8, "gpt-4o-mini", string(constant.EndpointTypeOpenAIResponse), false, false, "/v1/responses"},
		{"manual chat", 7, "gpt-4o-mini", string(constant.EndpointTypeOpenAI), false, false, "/v1/chat/completions"},
		{"other channel", 8, "gpt-4o-mini", "", false, false, "/v1/chat/completions"},
		{"other model", 7, "gpt-4o", "", false, false, "/v1/chat/completions"},
		{"global pass-through", 7, "gpt-4o-mini", "", true, false, "/v1/chat/completions"},
		{"channel pass-through", 7, "gpt-4o-mini", "", false, true, "/v1/chat/completions"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			settings.PassThroughRequestEnabled = tc.globalPass
			var paths []string
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				assert.Equal(t, http.MethodPost, r.Method)
				paths = append(paths, r.URL.Path)
				var body map[string]any
				assert.NoError(t, common.DecodeJson(r.Body, &body))
				assert.Equal(t, tc.model, body["model"])
				w.Header().Set("Content-Type", "application/json")
				if r.URL.Path == "/v1/responses" {
					assert.Contains(t, body, "input")
					assert.NotContains(t, body, "messages")
					_, _ = io.WriteString(w, `{"id":"resp_test","object":"response","status":"completed","model":"gpt-4o-mini","output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"hi"}]}],"usage":{"input_tokens":1,"output_tokens":1,"total_tokens":2}}`)
					return
				}
				assert.Contains(t, body, "messages")
				w.WriteHeader(http.StatusNotFound)
				_, _ = io.WriteString(w, `{"error":{"code":"unsupported_endpoint","message":"use Responses"}}`)
			}))
			ch := &model.Channel{Id: tc.id, Type: constant.ChannelTypeOpenAI, BaseURL: &upstream.URL, Key: "test", Models: tc.model}
			if tc.channelPass {
				ch.Setting = lo.ToPtr(`{"pass_through_body_enabled":true}`)
			}
			result := testChannel(t.Context(), ch, userID, "", tc.endpoint, false)
			upstream.Close()
			require.Equal(t, []string{tc.path}, paths, "%v", result.localErr)
			if tc.path == "/v1/responses" {
				require.NoError(t, result.localErr)
				require.Nil(t, result.newAPIError)
			} else {
				require.Error(t, result.localErr)
			}
		})
	}
}

func TestChannelTestRejectsHTML(t *testing.T) {
	userID := setupChannelCreateTest(t)
	previousRatios := ratio_setting.ModelRatio2JSONString()
	t.Cleanup(func() { require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(previousRatios)) })
	require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(`{"gpt-4o":1}`))
	fetch := system_setting.GetFetchSetting()
	previous := *fetch
	t.Cleanup(func() { *fetch = previous })
	fetch.AllowPrivateIp = true
	fetch.AllowedPorts = []string{"1-65535"}
	service.InitHttpClient()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = io.WriteString(w, "<html>private-proxy-information</html>")
	}))
	t.Cleanup(server.Close)
	ch := &model.Channel{Id: 7, Type: constant.ChannelTypeOpenAI, BaseURL: &server.URL, Key: "test-html", Models: "gpt-4o"}
	result := testChannel(t.Context(), ch, userID, "gpt-4o", string(constant.EndpointTypeOpenAI), false)
	require.ErrorContains(t, result.localErr, "HTML")
	assert.NotContains(t, result.localErr.Error(), "private-proxy-information")
	require.NotNil(t, result.newAPIError)
	assert.Equal(t, http.StatusBadGateway, result.newAPIError.StatusCode)
}

func TestChannelTestProtocolAndBody(t *testing.T) {
	for _, tc := range []struct {
		name        string
		channelType int
		mapping     string
		path        string
		request     dto.Request
	}{
		{"BAAI/bge-reranker-v2-m3", constant.ChannelTypeMokaAI, "", "/v1/rerank", &dto.RerankRequest{}},
		{"bge-m3", constant.ChannelTypeOpenAI, "", "/v1/embeddings", &dto.EmbeddingRequest{}},
		{"alias", constant.ChannelTypeOpenAI, `{"alias":"hop","hop":"gpt-image-2"}`, "/v1/images/generations", &dto.ImageRequest{}},
		{"doubao-seedream-4", constant.ChannelTypeVolcEngine, "", "/v1/images/generations", &dto.ImageRequest{}},
		{"gpt-5.3-codex", constant.ChannelTypeDeepSeek, `{"gpt-5.3-codex":"deepseek-v4-pro"}`, "/v1/chat/completions", &dto.GeneralOpenAIRequest{}},
		{"gpt-5.3-codex", constant.ChannelTypeOpenAI, "", "/v1/responses", &dto.OpenAIResponsesRequest{}},
		{"claude-sonnet", constant.ChannelTypeAnthropic, "", "/v1/messages", &dto.ClaudeRequest{}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ch := &model.Channel{Type: tc.channelType, ModelMapping: &tc.mapping}
			mapped, err := helper.ResolveMappedModel(tc.name, normalizeChannelModelMapping(ch))
			require.NoError(t, err)
			endpoint := automaticChannelTestEndpoint(ch, mapped)
			info, ok := common.GetDefaultEndpointInfo(endpoint)
			require.True(t, ok)
			assert.Equal(t, tc.path, info.Path)
			assert.IsType(t, tc.request, buildTestRequest(tc.name, string(endpoint), mapped, false))
		})
	}
}

func TestChannelHealthRecoversOnlySuccessfulAutomaticKeys(t *testing.T) {
	userID := setupChannelCreateTest(t)
	require.NoError(t, model.DB.AutoMigrate(&model.SystemTask{}, &model.Option{}))
	previousRatios := ratio_setting.ModelRatio2JSONString()
	oldTimeout := constant.StreamingTimeout
	constant.StreamingTimeout = 30
	t.Cleanup(func() { constant.StreamingTimeout = oldTimeout })
	auto, interval := common.AutomaticEnableChannelEnabled, common.RequestInterval
	fetch := system_setting.GetFetchSetting()
	previousFetch := *fetch
	t.Cleanup(func() {
		common.AutomaticEnableChannelEnabled, common.RequestInterval = auto, interval
		*fetch = previousFetch
		require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(previousRatios))
	})
	fetch.AllowPrivateIp = true
	fetch.AllowedPorts = []string{"1-65535"}
	service.InitHttpClient()
	common.AutomaticEnableChannelEnabled, common.RequestInterval = true, 0
	require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(`{"gpt-4o-mini":1}`))
	for _, cache := range []bool{false, true} {
		for _, partial := range []bool{false, true} {
			t.Run(fmt.Sprintf("cache=%t/partial=%t", cache, partial), func(t *testing.T) {
				common.MemoryCacheEnabled = cache
				var requests []string
				upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					var req dto.GeneralOpenAIRequest
					assert.NoError(t, common.DecodeJson(r.Body, &req))
					key := r.Header.Get("Authorization")
					stream := req.Stream != nil && *req.Stream
					requests = append(requests, fmt.Sprintf("%s/%t", key, stream))
					w.Header().Set("Content-Type", "application/json")
					if key != "Bearer healthy" {
						w.WriteHeader(http.StatusBadRequest)
						_, _ = io.WriteString(w, `{"error":{"message":"not available"}}`)
						return
					}
					if !stream {
						w.WriteHeader(http.StatusBadRequest)
						_, _ = io.WriteString(w, `{"error":{"message":"stream must be set to true"}}`)
						return
					}
					w.Header().Set("Content-Type", "text/event-stream")
					_, _ = io.WriteString(w, `data: {"choices":[{"index":0,"delta":{"content":"hello"},"finish_reason":"stop"}],"usage":{"prompt_tokens":1,"completion_tokens":1,"total_tokens":2}}

data: [DONE]

`)
				}))
				defer upstream.Close()
				ch := &model.Channel{Name: t.Name(), Type: constant.ChannelTypeOpenAI, Group: "audit-keys", Models: "gpt-4o-mini", BaseURL: &upstream.URL,
					Status: common.ChannelStatusAutoDisabled, Key: "healthy\nfailed\nmanual",
					ChannelInfo: model.ChannelInfo{IsMultiKey: true, MultiKeyMode: constant.MultiKeyModePolling, MultiKeySize: 3, MultiKeyPollingIndex: 1,
						MultiKeyStatusList:   map[int]int{0: common.ChannelStatusAutoDisabled, 1: common.ChannelStatusAutoDisabled, 2: common.ChannelStatusManuallyDisabled},
						MultiKeyDisabledTime: map[int]int64{0: 123, 1: 456}, MultiKeyDisabledReason: map[int]string{0: "rejected", 1: "expired"}}}
				if partial {
					ch.Key += "\nactive"
					ch.ChannelInfo.MultiKeySize++
					ch.Status = common.ChannelStatusEnabled
				} else {
					ch.SetOtherInfo(map[string]any{"status_reason": model.ChannelStatusReasonAllKeysDisabled})
				}
				require.NoError(t, ch.Insert())
				t.Cleanup(func() { require.NoError(t, ch.Delete()); model.InitChannelCache() })
				model.InitChannelCache()
				selected := selectChannelsForAutomaticTest([]*model.Channel{ch}, operation_setting.ChannelTestModePassiveRecovery)
				require.Len(t, selected, 1)
				if !partial {
					_, _, err := ch.GetNextEnabledKey()
					require.NotNil(t, err)
				}
				summary := testChannelForHealthCheck(t.Context(), ch, userID, false, 60000)
				assert.Equal(t, []string{"Bearer healthy/false", "Bearer healthy/true", "Bearer failed/false"}, requests)
				assert.Equal(t, channelTestSummary{Tested: 2, Succeeded: 1, Failed: 1, Enabled: 1}, summary)
				assert.Equal(t, common.ChannelStatusAutoDisabled, ch.ChannelInfo.MultiKeyStatusList[0])
				stored, err := model.GetChannelById(ch.Id, true)
				require.NoError(t, err)
				assert.Equal(t, common.ChannelStatusEnabled, stored.Status)
				assert.Equal(t, map[int]int{1: common.ChannelStatusAutoDisabled, 2: common.ChannelStatusManuallyDisabled}, stored.ChannelInfo.MultiKeyStatusList)
				assert.Equal(t, map[int]int64{1: 456}, stored.ChannelInfo.MultiKeyDisabledTime)
				assert.Equal(t, map[int]string{1: "expired"}, stored.ChannelInfo.MultiKeyDisabledReason)
				assert.Equal(t, 1, stored.ChannelInfo.MultiKeyPollingIndex)
				routed, err := model.GetRandomSatisfiedChannel(ch.Group, ch.Models, 0, nil)
				require.NoError(t, err)
				require.NotNil(t, routed)
				assert.Equal(t, stored.ChannelInfo.MultiKeyStatusList, routed.ChannelInfo.MultiKeyStatusList)
				require.True(t, model.UpdateChannelStatus(ch.Id, "", common.ChannelStatusManuallyDisabled, "manual operation"))
				changed, err := model.RecoverAutoDisabledKeys(ch, []int{1})
				require.NoError(t, err)
				assert.False(t, changed)
				manual, err := model.GetChannelById(ch.Id, true)
				require.NoError(t, err)
				assert.Equal(t, common.ChannelStatusManuallyDisabled, manual.Status)
				assert.Equal(t, common.ChannelStatusAutoDisabled, manual.ChannelInfo.MultiKeyStatusList[1])
			})
		}
	}
}

func TestChannelRetryFollowsPriorityAfterDisable(t *testing.T) {
	setupChannelCreateTest(t)
	require.NoError(t, model.DB.AutoMigrate(&model.SystemTask{}, &model.Option{}))
	for _, cache := range []bool{false, true} {
		t.Run(fmt.Sprintf("cache=%t", cache), func(t *testing.T) {
			common.MemoryCacheEnabled = cache
			const modelName = "priority-retry-test"
			var channels []*model.Channel
			for _, priority := range []int64{30, 20, 10, 0} {
				ch := &model.Channel{Name: fmt.Sprintf("priority-%d", priority), Type: constant.ChannelTypeOpenAI, Group: "audit-priority", Models: modelName, Key: "test", Status: common.ChannelStatusEnabled, Priority: &priority}
				if priority == 20 {
					ch.ModelMapping = lo.ToPtr(`{"priority-retry-test":"routed"}`)
				}
				require.NoError(t, ch.Insert())
				channels = append(channels, ch)
				t.Cleanup(func() { require.NoError(t, ch.Delete()) })
			}
			model.InitChannelCache()
			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			param := &service.RetryParam{Ctx: ctx, TokenGroup: "audit-priority", ModelName: modelName}
			for i, want := range []int{0, 1, 2, 3, 3} {
				got, _, err := service.CacheGetRandomSatisfiedChannel(param)
				require.NoError(t, err)
				require.NotNil(t, got)
				assert.Equal(t, channels[want].Id, got.Id)
				if i == 0 || i == 2 {
					require.True(t, model.UpdateChannelStatus(got.Id, "test", common.ChannelStatusAutoDisabled, "quota"))
				}
				param.IncreaseRetry()
			}
		})
	}
}

func TestCloudflareKeepsReasoningUsage(t *testing.T) {
	const raw = `{"prompt_tokens":10,"completion_tokens":31,"total_tokens":41,"completion_tokens_details":{"reasoning_tokens":30}}`
	for _, tc := range []struct {
		name                       string
		stream, include, estimated bool
	}{
		{"JSON", false, true, false}, {"zero reported", false, true, true}, {"SSE", true, true, false}, {"SSE opt out", true, false, false}, {"SSE empty usage", true, true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c, rec := newChannelTestContext(t.Context(), "/v1/chat/completions")
			info := &relaycommon.RelayInfo{RelayMode: relayconstant.RelayModeChatCompletions, RelayFormat: types.RelayFormatOpenAI, ChannelMeta: &relaycommon.ChannelMeta{ChannelType: constant.ChannelCloudflare, UpstreamModelName: "cf-test"}, IsStream: tc.stream, ShouldIncludeUsage: tc.include}
			info.SetEstimatePromptTokens(3)
			a := &cloudflare.Adaptor{}
			reported := raw
			if tc.estimated {
				reported = "{}"
			}
			body := `{"choices":[{"message":{"role":"assistant","content":"hello"},"finish_reason":"stop"}],"usage":` + reported + "}"
			if tc.stream {
				req := &dto.GeneralOpenAIRequest{Stream: lo.ToPtr(true), StreamOptions: &dto.StreamOptions{IncludeUsage: new(tc.include)}}
				_, err := a.ConvertOpenAIRequest(c, info, req)
				require.NoError(t, err)
				require.Equal(t, new(true), req.StreamOptions.IncludeUsage)
				body = `data: {"choices":[{"delta":{"content":"hello"},"finish_reason":"stop"}]}` + "\n\n" + `data: {"choices":[],"usage":` + reported + "}\n\ndata: [DONE]\n\n"
			}
			resp := &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}
			got, apiErr := a.DoResponse(c, resp, info)
			require.Nil(t, apiErr)
			usage := got.(*dto.Usage)
			require.NotNil(t, usage)
			if tc.estimated {
				assert.Equal(t, 3, usage.PromptTokens)
				assert.Positive(t, usage.CompletionTokens)
			} else {
				assert.Equal(t, 31, usage.CompletionTokens)
				assert.Equal(t, 30, usage.CompletionTokenDetails.ReasoningTokens)
			}
			assert.Equal(t, tc.include, strings.Contains(rec.Body.String(), `"usage":`))
			assert.Contains(t, rec.Body.String(), "hello")
			if tc.stream {
				assert.Equal(t, 1, strings.Count(rec.Body.String(), "[DONE]"))
			}
		})
	}
}

func TestChannelRerankResponseEnvelopes(t *testing.T) {
	for _, tc := range []struct {
		body string
		ok   bool
	}{
		{`{"results":[{"index":1,"relevance_score":0.5}],"usage":{"prompt_tokens":5}}`, true},
		{`{"output":{"results":[{"index":1,"relevance_score":0.5}]},"usage":{"total_tokens":5}}`, true},
		{`{"output":{}}`, false},
	} {
		c, rec := newChannelTestContext(t.Context(), "/v1/rerank")
		resp := &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(tc.body))}
		info := &relaycommon.RelayInfo{RelayMode: relayconstant.RelayModeRerank, ChannelMeta: &relaycommon.ChannelMeta{ChannelType: constant.ChannelTypeOpenAI}}
		got, apiErr := (&openai.Adaptor{}).DoResponse(c, resp, info)
		if !tc.ok {
			require.NotNil(t, apiErr)
			assert.Empty(t, rec.Body.String())
			continue
		}
		require.Nil(t, apiErr)
		assert.Equal(t, 5, got.(*dto.Usage).PromptTokens)
		var result dto.RerankResponse
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &result))
		assert.Equal(t, []dto.RerankResponseResult{{Index: 1, RelevanceScore: 0.5}}, result.Results)
	}
}

func TestProviderEmbeddingContracts(t *testing.T) {
	for _, tc := range []struct {
		model                   string
		adaptor                 channel.Adaptor
		path, request, response string
	}{
		{"gemini-embedding-001", &vertex.Adaptor{}, ":predict", `{"instances":[{"content":"hello"}],"parameters":{"outputDimensionality":2}}`, `{"predictions":[{"embeddings":{"statistics":{"token_count":8.0},"values":[0.125,-0.5]}}]}`},
		{"gemini-embedding-2", &vertex.Adaptor{}, ":embedContent", `{"content":{"parts":[{"text":"hello"}]},"outputDimensionality":2}`, `{"embedding":{"values":[0.125,-0.5]},"usageMetadata":{"promptTokenCount":8}}`},
		{"doubao-embedding-vision-250615", &volcengine.Adaptor{}, "/embeddings/multimodal", `{"model":"doubao-embedding-vision-250615","input":[{"type":"text","text":"hello"}],"dimensions":2}`, `{"data":{"embedding":[0.125,-0.5]},"usage":{"prompt_tokens":8,"prompt_tokens_details":{"image_tokens":3}}}`},
	} {
		t.Run(tc.model, func(t *testing.T) {
			c, rec := newChannelTestContext(t.Context(), "/v1/embeddings")
			req := dto.EmbeddingRequest{Model: tc.model, Input: []any{"hello"}, Dimensions: lo.ToPtr(2)}
			info := &relaycommon.RelayInfo{Request: &req, RelayMode: relayconstant.RelayModeEmbeddings, OriginModelName: tc.model, ChannelMeta: &relaycommon.ChannelMeta{ChannelBaseUrl: "https://example.test", UpstreamModelName: tc.model, ChannelOtherSettings: dto.ChannelOtherSettings{VertexKeyType: dto.VertexKeyTypeAPIKey}}}
			tc.adaptor.Init(info)
			body, err := tc.adaptor.ConvertEmbeddingRequest(c, info, req)
			require.NoError(t, err)
			encoded, err := common.Marshal(body)
			require.NoError(t, err)
			assert.JSONEq(t, tc.request, string(encoded))
			url, err := tc.adaptor.GetRequestURL(info)
			require.NoError(t, err)
			assert.Contains(t, url, tc.path)
			got, apiErr := tc.adaptor.DoResponse(c, &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(tc.response))}, info)
			require.Nil(t, apiErr)
			assert.Equal(t, 8, got.(*dto.Usage).PromptTokens)
			var result dto.EmbeddingResponse
			require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &result))
			assert.Equal(t, []dto.EmbeddingResponseItem{{Object: "embedding", Embedding: []float64{0.125, -0.5}}}, result.Data)
		})
	}
}

func TestQianfanConvertedMessagesUseChatURL(t *testing.T) {
	info := &relaycommon.RelayInfo{RelayFormat: types.RelayFormatClaude, ChannelMeta: &relaycommon.ChannelMeta{ChannelBaseUrl: "https://example.test"}}
	path, err := (&baidu_v2.Adaptor{}).GetRequestURL(info)
	require.NoError(t, err)
	assert.Equal(t, "https://example.test/v2/chat/completions", path)
}

func TestEmbeddingContractsRejectPartialConversion(t *testing.T) {
	c, rec := newChannelTestContext(t.Context(), "/v1/embeddings")
	req := dto.EmbeddingRequest{Model: "doubao-embedding-vision-250615"}
	info := &relaycommon.RelayInfo{Request: &req, RelayMode: relayconstant.RelayModeEmbeddings, ChannelMeta: &relaycommon.ChannelMeta{UpstreamModelName: "gemini-embedding-001"}}
	part := map[string]any{"type": "text", "text": "context"}
	for _, input := range [][]any{{part, "ignored"}, {"ignored", part}, {"ok", 0.1}} {
		req.Input = input
		for _, a := range []channel.Adaptor{&volcengine.Adaptor{}, &vertex.Adaptor{}} {
			_, err := a.ConvertEmbeddingRequest(c, info, req)
			var apiErr *types.NewAPIError
			require.ErrorAs(t, err, &apiErr)
			assert.Equal(t, http.StatusBadRequest, apiErr.StatusCode)
		}
	}
	req.Input = []any{part, map[string]any{"type": "image_url", "image_url": map[string]string{"url": "https://example.test/a.png"}}}
	got, err := (&volcengine.Adaptor{}).ConvertEmbeddingRequest(c, info, req)
	require.NoError(t, err)
	assert.Equal(t, req, got)
	req.Input = []any{"one", "two"}
	req.EncodingFormat = "base64"
	resp := func() *http.Response {
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"predictions":[{"embeddings":{"values":[1,-0.5],"statistics":{"token_count":2}}}]}`))}
	}
	a := &vertex.Adaptor{}
	_, apiErr := a.DoResponse(c, resp(), info)
	require.NotNil(t, apiErr)
	assert.Equal(t, http.StatusBadGateway, apiErr.StatusCode)
	assert.Empty(t, rec.Body.String())
	req.Input = "one"
	_, apiErr = a.DoResponse(c, resp(), info)
	require.Nil(t, apiErr)
	assert.Contains(t, rec.Body.String(), "AACAPwAAAL8=")
}

func TestVendorAnthropicAndModelListPaths(t *testing.T) {
	service.InitHttpClient()
	for _, tc := range []struct {
		channelType         int
		adaptor             channel.Adaptor
		prefix, model, path string
	}{
		{constant.ChannelTypeAli, &ali.Adaptor{}, "/apps/anthropic", "qwen3.6-plus", "/compatible-mode/v1/models"},
		{constant.ChannelTypeMiniMax, &minimax.Adaptor{}, "/anthropic", "MiniMax-M2.1", "/v1/models"},
		{constant.ChannelTypeDeepSeek, &deepseek.Adaptor{}, "/anthropic", "deepseek-chat", "/v1/models"},
	} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			assert.Equal(t, tc.path, r.URL.Path)
			w.Header().Set("Content-Type", "application/json")
			_, _ = fmt.Fprintf(w, `{"data":[{"id":%q}]}`, tc.model)
		}))
		t.Cleanup(server.Close)
		for _, suffix := range []string{"", "/v1", tc.prefix + "/", tc.prefix + "/v1/messages"} {
			base := server.URL + "/proxy" + suffix
			info := &relaycommon.RelayInfo{RelayFormat: types.RelayFormatClaude, ChannelMeta: &relaycommon.ChannelMeta{ChannelBaseUrl: base, UpstreamModelName: tc.model}}
			got, err := tc.adaptor.GetRequestURL(info)
			require.NoError(t, err)
			assert.Equal(t, server.URL+"/proxy"+tc.prefix+"/v1/messages", got)
		}
		base := server.URL + tc.prefix
		models, err := fetchChannelUpstreamModelIDs(&model.Channel{Type: tc.channelType, BaseURL: &base, Key: "fixture"})
		require.NoError(t, err)
		assert.Equal(t, []string{tc.model}, models)
	}
}

func TestChannelTestMiniMaxAuthorization(t *testing.T) {
	userID := setupChannelCreateTest(t)
	previousRatios := ratio_setting.ModelRatio2JSONString()
	t.Cleanup(func() { require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(previousRatios)) })
	require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(`{"gpt-4o":1}`))
	fetch := system_setting.GetFetchSetting()
	previous := *fetch
	t.Cleanup(func() { *fetch = previous })
	fetch.AllowPrivateIp = true
	fetch.AllowedPorts = []string{"1-65535"}
	service.InitHttpClient()
	for _, status := range []int{200, 401} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(status)
			_, _ = io.WriteString(w, `{"base_resp":{"status_code":1004,"status_msg":"sensitive message"}}`)
		}))
		ch := &model.Channel{Id: 17, Type: constant.ChannelTypeMiniMax, BaseURL: &server.URL, Key: "test-minimax", Models: "gpt-4o"}
		result := testChannel(t.Context(), ch, userID, "gpt-4o", string(constant.EndpointTypeOpenAI), false)
		server.Close()
		require.ErrorContains(t, result.localErr, "1004")
		assert.NotContains(t, result.localErr.Error(), "sensitive message")
	}
}
