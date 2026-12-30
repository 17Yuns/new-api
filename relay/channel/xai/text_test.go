package xai

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestChatCompletionIncludesReasoningOnce(t *testing.T) {
	for _, tc := range []struct {
		usage                   string
		total, completion, text int
	}{
		{`{"prompt_tokens":8,"completion_tokens":2,"total_tokens":14,"completion_tokens_details":{"reasoning_tokens":4}}`, 14, 6, 2},
		{`{"prompt_tokens":8,"completion_tokens":2,"completion_tokens_details":{"reasoning_tokens":4}}`, 14, 6, 2},
		{`{"prompt_tokens":8,"completion_tokens":2,"total_tokens":3}`, 10, 2, 2},
		{`{"prompt_tokens":8,"total_tokens":10,"completion_tokens_details":{"reasoning_tokens":4}}`, 10, 2, 0},
	} {
		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
		resp := &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"choices":[{"message":{"content":"hello"}}],"usage":` + tc.usage + "}"))}
		info := &relaycommon.RelayInfo{ChannelMeta: &relaycommon.ChannelMeta{}}
		usage, err := xAIHandler(c, info, resp)
		require.Nil(t, err)
		assert.Equal(t, tc.total, usage.TotalTokens)
		assert.Equal(t, tc.completion, usage.CompletionTokens)
		assert.Equal(t, tc.text, usage.CompletionTokenDetails.TextTokens)
	}
}

func TestServerToolUsageAcrossChatAndResponses(t *testing.T) {
	previousUnit, previousTimeout := common.QuotaPerUnit, constant.StreamingTimeout
	common.QuotaPerUnit, constant.StreamingTimeout = 1000, 30
	t.Cleanup(func() {
		common.QuotaPerUnit, constant.StreamingTimeout = previousUnit, previousTimeout
		operation_setting.DeleteToolPriceForTest("x_search:grok*")
	})
	const legacy = `{"x_search_calls":3,"web_search_calls":0,"file_search_calls":0}`
	const modern = `{"x_search_calls":3,"x_posts_fetched":2,"x_users_fetched":1,"web_search_calls":1}`
	for _, tc := range []struct {
		name, counters string
		price, want    int
	}{
		{"no implied legacy price", legacy, 0, 0},
		{"legacy", legacy, 7, 21},
		{"posts and profiles replace calls", modern, 7, 25},
		{"explicit zero overrides calls", `{"x_search_calls":3,"x_posts_fetched":0}`, 7, 0},
		{"bad counters", `{"x_search_calls":-1,"web_search_calls":1.5,"file_search_calls":"2"}`, 7, 0},
		{"no hosted calls", `{}`, 7, 0},
		{"whole count with exponent", `{"x_search_calls":30e-1}`, 7, 21},
		{"file search", `{"file_search_calls":2}`, 7, 5},
		{"bounded", `{"x_search_calls":1000000000000000000000000}`, 7, 7 * relaycommon.MaxBillableToolCallCount},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if tc.price != 0 {
				operation_setting.SetToolPriceForTest("x_search:grok*", float64(tc.price))
			} else {
				operation_setting.DeleteToolPriceForTest("x_search:grok*")
			}
			for _, mode := range []int{relayconstant.RelayModeChatCompletions, relayconstant.RelayModeResponses} {
				for _, stream := range []bool{false, true} {
					quota := xaiServerToolQuota(t, mode, stream, tc.counters)
					assert.Equal(t, tc.want, quota, "mode=%d stream=%t", mode, stream)
				}
			}
		})
	}

	operation_setting.SetToolPriceForTest("x_search:grok*", 7)
	const posts = `{"x_posts_fetched":2}`
	for _, frames := range [][]string{{posts, legacy}, {legacy, posts}} {
		assert.Equal(t, 10, xaiServerToolQuota(t, relayconstant.RelayModeChatCompletions, true, frames...))
	}
}

func xaiServerToolQuota(t *testing.T, mode int, stream bool, snapshots ...string) int {
	t.Helper()
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/responses", nil)
	info := &relaycommon.RelayInfo{
		OriginModelName: "grok-test", RelayMode: mode, IsStream: stream,
		ChannelMeta: &relaycommon.ChannelMeta{ChannelType: constant.ChannelTypeXai, UpstreamModelName: "grok-test"},
	}
	info.PriceData.GroupRatioInfo.GroupRatio = 1
	adaptor := &Adaptor{}
	adaptor.Init(info)
	info.CountBillableToolCall(dto.BuildInCallFunctionCall, "x_search")
	var raw string
	if mode == relayconstant.RelayModeChatCompletions {
		c.Request.URL.Path = "/v1/chat/completions"
		const header = `{"model":"grok-test","choices":[{"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":1,"completion_tokens_details":{"reasoning_tokens":30},"total_tokens":34,"server_tool_use":`
		if stream {
			var events strings.Builder
			for _, snapshot := range snapshots {
				events.WriteString("data: " + header + snapshot + "}}\n\n")
			}
			raw = events.String() + "data: [DONE]\n\n"
		} else {
			raw = header + snapshots[0] + "}}"
		}
	} else {
		const header = `{"status":"completed","model":"grok-test","output":[],"usage":{"input_tokens":3,"output_tokens":31,"output_tokens_details":{"reasoning_tokens":30},"total_tokens":34,"server_side_tool_usage_details":`
		raw = header + snapshots[0] + "}}"
		if stream {
			raw = `data: {"type":"response.completed","response":` + raw + "}\n\n"
		}
	}
	resp := &http.Response{StatusCode: http.StatusOK, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(raw))}
	value, apiErr := adaptor.DoResponse(c, resp, info)
	require.Nil(t, apiErr)
	usage := value.(*dto.Usage)
	require.NotNil(t, usage)
	assert.Equal(t, 31, usage.CompletionTokens)
	assert.Equal(t, 30, usage.CompletionTokenDetails.ReasoningTokens)
	quota, _, _ := service.ChannelTestQuota(c, info, usage)
	return quota
}
