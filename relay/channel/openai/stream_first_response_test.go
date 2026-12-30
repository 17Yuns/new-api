package openai

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/MoeForge/moego/ojson"
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestHasOpenAIStreamOutput(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		data string
		want bool
	}{
		{
			name: "role and empty content keepalive chunk",
			data: `{"id":"chatcmpl-1","object":"chat.completion.chunk","created":1700000005,"model":"gpt-4o","choices":[{"index":0,"delta":{"role":"assistant","content":""},"finish_reason":null}]}`,
			want: false,
		},
		{
			name: "role only chunk",
			data: `{"id":"chatcmpl-1","object":"chat.completion.chunk","created":1700000000,"model":"gpt-4o","choices":[{"index":0,"delta":{"role":"assistant"}}]}`,
			want: false,
		},
		{
			name: "null content and empty tool calls",
			data: `{"choices":[{"index":0,"delta":{"role":"assistant","content":null,"reasoning_content":null,"tool_calls":[]},"finish_reason":null}]}`,
			want: false,
		},
		{
			name: "usage only chunk with empty choices",
			data: `{"id":"chatcmpl-1","choices":[],"usage":{"prompt_tokens":100,"completion_tokens":0,"total_tokens":100}}`,
			want: false,
		},
		{
			name: "zero output content filter terminal chunk",
			data: `{"choices":[{"index":0,"delta":{"content":""},"finish_reason":"content_filter"}],"usage":{"prompt_tokens":100,"completion_tokens":0,"total_tokens":100}}`,
			want: false,
		},
		{
			name: "legacy completions empty text",
			data: `{"choices":[{"index":0,"text":"","finish_reason":null}]}`,
			want: false,
		},
		{
			name: "inline error object",
			data: `{"error":{"message":"upstream failed","type":"server_error"}}`,
			want: false,
		},
		{
			name: "non-json payload",
			data: `not-json`,
			want: false,
		},
		{
			name: "text content token",
			data: `{"choices":[{"index":0,"delta":{"content":"Hello"}}]}`,
			want: true,
		},
		{
			name: "whitespace content token",
			data: `{"choices":[{"index":0,"delta":{"content":" "}}]}`,
			want: true,
		},
		{
			name: "reasoning_content token",
			data: `{"choices":[{"index":0,"delta":{"reasoning_content":"The"}}]}`,
			want: true,
		},
		{
			name: "reasoning alias token",
			data: `{"choices":[{"index":0,"delta":{"reasoning":"Step 1"}}]}`,
			want: true,
		},
		{
			name: "reasoning_details array",
			data: `{"choices":[{"index":0,"delta":{"reasoning_details":[{"type":"reasoning.text","text":"step"}]}}]}`,
			want: true,
		},
		{
			name: "refusal token",
			data: `{"choices":[{"index":0,"delta":{"refusal":"I cannot help with that."}}]}`,
			want: true,
		},
		{
			name: "tool_calls chunk",
			data: `{"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"get_weather","arguments":""}}]}}]}`,
			want: true,
		},
		{
			name: "legacy function_call chunk",
			data: `{"choices":[{"index":0,"delta":{"function_call":{"name":"get_weather","arguments":""}}}]}`,
			want: true,
		},
		{
			name: "audio chunk",
			data: `{"choices":[{"index":0,"delta":{"audio":{"id":"audio_1","data":"//uQ"}}}]}`,
			want: true,
		},
		{
			name: "annotations chunk",
			data: `{"choices":[{"index":0,"delta":{"annotations":[{"type":"url_citation"}]}}]}`,
			want: true,
		},
		{
			name: "multimodal content array",
			data: `{"choices":[{"index":0,"delta":{"content":[{"type":"text","text":"Hi"}]}}]}`,
			want: true,
		},
		{
			name: "legacy completions non-empty text",
			data: `{"choices":[{"index":0,"text":"Hello"}]}`,
			want: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			assert.Equal(t, tt.want, hasOpenAIStreamOutput(tt.data))
		})
	}
}

func TestOaiStreamHandler_FirstResponseTimeSkipsEmptyChunks(t *testing.T) {
	oldTimeout := constant.StreamingTimeout
	constant.StreamingTimeout = 30
	t.Cleanup(func() { constant.StreamingTimeout = oldTimeout })

	pr, pw := io.Pipe()
	go func() {
		defer pw.Close()
		_, _ = fmt.Fprint(pw, "data: {\"id\":\"chatcmpl-1\",\"object\":\"chat.completion.chunk\",\"created\":1700000005,\"model\":\"gpt-4o\",\"choices\":[{\"index\":0,\"delta\":{\"role\":\"assistant\",\"content\":\"\"},\"finish_reason\":null}]}\n\n")
		time.Sleep(80 * time.Millisecond)
		_, _ = fmt.Fprint(pw, "data: {\"id\":\"chatcmpl-1\",\"object\":\"chat.completion.chunk\",\"created\":1700000000,\"model\":\"gpt-4o\",\"choices\":[{\"index\":0,\"delta\":{\"reasoning_content\":\"Think\"},\"finish_reason\":null}]}\n\n")
		_, _ = fmt.Fprint(pw, "data: {\"id\":\"chatcmpl-1\",\"object\":\"chat.completion.chunk\",\"created\":1700000000,\"model\":\"gpt-4o\",\"choices\":[{\"index\":0,\"delta\":{\"content\":\"Hello\"},\"finish_reason\":null}]}\n\n")
		_, _ = fmt.Fprint(pw, "data: {\"id\":\"chatcmpl-1\",\"object\":\"chat.completion.chunk\",\"created\":1700000000,\"model\":\"gpt-4o\",\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"stop\"}],\"usage\":{\"prompt_tokens\":100,\"completion_tokens\":10,\"total_tokens\":110}}\n\n")
		_, _ = fmt.Fprint(pw, "data: [DONE]\n\n")
	}()

	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)

	stream := true
	info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAI, &dto.GeneralOpenAIRequest{Model: "gpt-4o", Stream: &stream}, nil)
	require.NoError(t, err)
	info.ChannelMeta = &relaycommon.ChannelMeta{UpstreamModelName: "gpt-4o"}
	info.DisablePing = true

	usage, apiErr := OaiStreamHandler(c, info, &http.Response{Body: pr})
	require.Nil(t, apiErr)
	require.NotNil(t, usage)
	assert.Equal(t, 100, usage.PromptTokens)
	assert.Equal(t, 10, usage.CompletionTokens)
	assert.True(t, info.HasSendResponse())
	assert.GreaterOrEqual(t, info.FirstResponseTime.Sub(info.StartTime), 70*time.Millisecond)
	assert.Contains(t, recorder.Body.String(), `"reasoning_content":"Think"`)
	assert.Contains(t, recorder.Body.String(), `"content":"Hello"`)
}

func TestOaiStreamHandler_ZeroOutputDoesNotSetFirstResponseTime(t *testing.T) {
	oldTimeout := constant.StreamingTimeout
	constant.StreamingTimeout = 30
	t.Cleanup(func() { constant.StreamingTimeout = oldTimeout })

	body := strings.Join([]string{
		`data: {"id":"chatcmpl-2","object":"chat.completion.chunk","created":1700000005,"model":"gpt-4o-mini","choices":[{"index":0,"delta":{"role":"assistant","content":""},"finish_reason":null}]}`,
		`data: {"id":"chatcmpl-2","object":"chat.completion.chunk","created":1700000000,"model":"gpt-4o-mini","choices":[{"index":0,"delta":{"content":""},"finish_reason":"content_filter"}],"usage":{"prompt_tokens":100,"completion_tokens":0,"total_tokens":100}}`,
		`data: [DONE]`,
		``,
	}, "\n\n")

	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)

	stream := true
	info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAI, &dto.GeneralOpenAIRequest{Model: "gpt-4o-mini", Stream: &stream}, nil)
	require.NoError(t, err)
	info.ChannelMeta = &relaycommon.ChannelMeta{UpstreamModelName: "gpt-4o-mini"}
	info.DisablePing = true

	usage, apiErr := OaiStreamHandler(c, info, &http.Response{Body: io.NopCloser(strings.NewReader(body))})
	require.Nil(t, apiErr)
	require.NotNil(t, usage)
	assert.Equal(t, 0, usage.CompletionTokens)
	assert.False(t, info.HasSendResponse())
}

func TestHandleStreamFormatPreservesToolCallDeltas(t *testing.T) {
	const calls = `[
		{"index":0,"function":{"arguments":"1}"}},
		{"index":1,"id":"call_2","type":"function","function":{"name":"lookup","arguments":""}}
	]`
	const data = `{"choices":[{"index":0,"delta":{"tool_calls":` + calls + `}}]}`

	for _, tc := range []struct {
		name                        string
		forceFormat, thinkToContent bool
	}{
		{"force_format", true, false},
		{"thinking_to_content", false, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(recorder)
			c.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
			info := &relaycommon.RelayInfo{RelayFormat: types.RelayFormatOpenAI}
			require.NoError(t, HandleStreamFormat(c, info, data, tc.forceFormat, tc.thinkToContent))

			frame := strings.TrimPrefix(recorder.Body.String(), "data: ")
			assert.JSONEq(t, calls, ojson.Get(frame, "choices.0.delta.tool_calls").Raw)
		})
	}
}

func TestOaiStreamHandlerClaudeMessageFraming(t *testing.T) {
	oldTimeout := constant.StreamingTimeout
	constant.StreamingTimeout = 30
	t.Cleanup(func() { constant.StreamingTimeout = oldTimeout })

	const (
		role      = `data: {"id":"chat-1","choices":[{"delta":{"role":"assistant"}}]}`
		text      = `data: {"id":"chat-1","choices":[{"delta":{"content":"ok"}}]}`
		usage     = `"usage":{"prompt_tokens":11,"completion_tokens":2,"total_tokens":13}`
		stop      = `data: {"id":"chat-1","choices":[{"delta":{},"finish_reason":"stop"}],` + usage + `}`
		single    = `data: {"id":"chat-1","choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}],` + usage + `}`
		tool      = `data: {"id":"chat-1","choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"read","arguments":"{}"}}]},"finish_reason":"tool_calls"}]}`
		usageOnly = `data: {"id":"chat-1","choices":[],` + usage + `}`
	)
	for _, tc := range []struct {
		name       string
		frames     []string
		stopReason string
	}{
		{"single frame", []string{single}, "end_turn"},
		{"separate stop", []string{text, stop}, "end_turn"},
		{"tool with trailing usage", []string{tool, usageOnly}, "tool_use"},
		{"trailing usage after message stop", []string{single, usageOnly}, "end_turn"},
		{"role before text", []string{role, text, stop}, "end_turn"},
		{"malformed frame before text", []string{"data: not-json", text, stop}, "end_turn"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(recorder)
			c.Request = httptest.NewRequest(http.MethodPost, "/v1/messages", nil)
			stream := true
			info := relaycommon.GenRelayInfoClaude(c, &dto.ClaudeRequest{Model: "gpt-test", Stream: &stream})
			info.ChannelMeta = &relaycommon.ChannelMeta{UpstreamModelName: "gpt-test"}
			info.DisablePing = true

			body := strings.Join(tc.frames, "\n\n") + "\n\ndata: [DONE]\n\n"
			_, apiErr := OaiStreamHandler(c, info, &http.Response{Body: io.NopCloser(strings.NewReader(body))})
			require.Nil(t, apiErr)

			got := recorder.Body.String()
			var events []string
			for line := range strings.SplitSeq(got, "\n") {
				if event, ok := strings.CutPrefix(line, "event: "); ok {
					events = append(events, event)
				}
			}
			assert.Equal(t, []string{
				"message_start", "content_block_start", "content_block_delta",
				"content_block_stop", "message_delta", "message_stop",
			}, events)
			_, delta, ok := strings.Cut(got, "event: message_delta\n")
			require.True(t, ok)
			assert.Contains(t, delta, `"stop_reason":"`+tc.stopReason+`"`)
			assert.Contains(t, delta, `"input_tokens":11`)
			assert.Contains(t, delta, `"output_tokens":2`)
		})
	}
}

func TestOaiStreamHandlerClaudeFinalizesOnlyCleanOutput(t *testing.T) {
	oldTimeout := constant.StreamingTimeout
	constant.StreamingTimeout = 30
	t.Cleanup(func() { constant.StreamingTimeout = oldTimeout })

	const (
		role  = `data: {"id":"c","choices":[{"delta":{"role":"assistant"}}]}` + "\n\n"
		text  = `data: {"id":"c","choices":[{"delta":{"content":"hello"}}]}` + "\n\n"
		tool  = `data: {"id":"c","choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_a","function":{"name":"read","arguments":"{}"}}]}}]}` + "\n\n"
		usage = `data: {"choices":[],"usage":{"prompt_tokens":7,"completion_tokens":2}}` + "\n\n"
		done  = "data: [DONE]\n\n"
	)
	for _, tc := range []struct {
		name, body, stopReason string
		wantError              bool
	}{
		{"single text chunk", text + done, "end_turn", false},
		{"text after role", role + text + done, "end_turn", false},
		{"tool without finish reason", tool + done, "tool_use", false},
		{"empty", done, "", false},
		{"role only", role + done, "", false},
		{"role followed by usage", role + usage + done, "", false},
		{"empty object", "data: {}\n\n" + done, "", false},
		{"bare EOF", text, "", false},
		{"usage before EOF", text + usage, "", false},
		{"usage before done", text + usage + done, "end_turn", false},
		{"explicit stop before EOF", text + `data: {"choices":[{"delta":{},"finish_reason":"stop"}]}` + "\n\n", "end_turn", false},
		{"empty trailer before EOF", text + "data: {}\n\n", "", false},
		{"empty trailer before done", text + "data: {}\n\n" + done, "end_turn", false},
		{"bad frame", text + "data: not-json\n\n" + done, "", false},
		{"usage after bad frame", text + "data: not-json\n\n" + usage + done, "", false},
		{"incomplete tool", strings.Replace(tool, `"arguments":"{}"`, `"arguments":"{"`, 1) + done, "", true},
		{"upstream error", text + `data: {"error":{"message":"upstream failed","type":"server_error"}}` + "\n\n" + done, "", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c, recorder, resp, info := newResponsesChatTestContext(t, tc.body, true)
			c.Request = httptest.NewRequest(http.MethodPost, "/v1/messages", nil)
			info.RelayFormat = types.RelayFormatClaude
			info.SetEstimatePromptTokens(11)
			_, apiErr := OaiStreamHandler(c, info, resp)
			require.Nil(t, apiErr)
			got := recorder.Body.String()
			assert.Equal(t, tc.wantError, strings.Contains(got, "event: error\n"))
			if tc.stopReason == "" {
				if strings.HasPrefix(tc.body, role) {
					assert.NotContains(t, got, "event: message_start\n")
				}
				assert.NotContains(t, got, "event: message_stop\n")
				assert.NotContains(t, got, "event: message_delta\n")
				if tc.wantError {
					assert.True(t, info.StreamStatus.ResponseFailed())
				}
				return
			}
			assert.Equal(t, 1, strings.Count(got, "event: message_start\n"))
			assert.Equal(t, 1, strings.Count(got, "event: content_block_stop\n"))
			assert.Equal(t, 1, strings.Count(got, "event: message_delta\n"))
			assert.Equal(t, 1, strings.Count(got, "event: message_stop\n"))
			requireOrderedSubstrings(t, got, "event: content_block_start\n", "event: content_block_delta\n", "event: content_block_stop\n", "event: message_delta\n", `"stop_reason":"`+tc.stopReason+`"`, "event: message_stop\n")
		})
	}
}

func TestOaiStreamHandlerClaudeUsageBetweenDeltas(t *testing.T) {
	oldTimeout := constant.StreamingTimeout
	constant.StreamingTimeout = 30
	t.Cleanup(func() { constant.StreamingTimeout = oldTimeout })
	body := strings.Join([]string{
		`data: {"id":"chat-1","model":"deepseek","choices":[{"delta":{"role":"assistant"}}],"usage":{"prompt_tokens":10}}`,
		`data: {"choices":[{"delta":{"content":"first"}}]}`,
		`data: {"choices":[],"usage":{"completion_tokens":2}}`,
		`data: {"choices":[{"delta":{"content":"second"},"finish_reason":"stop"}]}`,
		`data: {"choices":[],"usage":{"prompt_tokens":12,"prompt_cache_hit_tokens":5,"completion_tokens":4}}`,
		"data: [DONE]", "",
	}, "\n\n")
	c, recorder, resp, info := newResponsesChatTestContext(t, body, true)
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/messages", nil)
	info.RelayFormat = types.RelayFormatClaude
	info.ChannelType = constant.ChannelTypeDeepSeek
	usage, apiErr := OaiStreamHandler(c, info, resp)
	require.Nil(t, apiErr)
	require.NotNil(t, usage)
	assert.Equal(t, 12, usage.PromptTokens)
	assert.Equal(t, 4, usage.CompletionTokens)
	got := recorder.Body.String()
	assert.Equal(t, 1, strings.Count(got, "event: message_start\n"))
	assert.Equal(t, 1, strings.Count(got, "event: message_stop\n"))
	requireOrderedSubstrings(t, got, "event: message_start\n", `"text":"first"`, `"text":"second"`, "event: message_delta\n", "event: message_stop\n")
	start, tail, found := strings.Cut(got, "event: message_delta\n")
	require.True(t, found)
	assert.Contains(t, start, `"id":"chat-1"`)
	assert.Contains(t, start, `"model":"deepseek"`)
	assert.Contains(t, start, `"input_tokens":10`)
	assert.Contains(t, tail, `"input_tokens":7`)
	assert.Contains(t, tail, `"cache_read_input_tokens":5`)
	assert.Contains(t, tail, `"output_tokens":4`)
}

func TestNativeChatDeliveryAndInterruption(t *testing.T) {
	old := constant.StreamingTimeout
	constant.StreamingTimeout = 30
	t.Cleanup(func() { constant.StreamingTimeout = old })
	const role = `data: {"choices":[{"index":0,"delta":{"role":"assistant"}}]}` + "\n\n"
	const text = `data: {"choices":[{"index":0,"delta":{"content":"hello"}}]}` + "\n\n"
	const tool = `data: {"vendor":7,"choices":[{"index":0,"delta":{"tool_calls":[{"id":"call","type":"function","function":{"name":"find","arguments":"{}"}}]},"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":6,"completion_tokens":2,"total_tokens":8}}` + "\n\n"
	const input = `data: {"choices":[],"usage":{"prompt_tokens":17,"total_tokens":17}}` + "\n\n"
	t.Run("provider terminal message and null choices", func(t *testing.T) {
		const last = `data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop","message":{"content":"hello"}}]}` + "\n\n"
		const totals = `data: {"choices":null,"usage":{"prompt_tokens":2,"completion_tokens":1,"total_tokens":3}}` + "\n\ndata: [DONE]\n\n"
		c, rec, resp, info := newResponsesChatTestContext(t, text+last+totals, true)
		info.ChannelType = constant.ChannelTypeMiniMax
		info.RelayMode = relayconstant.RelayModeChatCompletions
		usage, apiErr := OaiStreamHandler(c, info, resp)
		require.Nil(t, apiErr)
		require.NotNil(t, usage)
		assert.Equal(t, 3, usage.TotalTokens)
		assert.False(t, info.StreamStatus.HasErrors())
		assert.Equal(t, 1, strings.Count(rec.Body.String(), "hello"))
		assert.Contains(t, rec.Body.String(), `"finish_reason":"stop"`)
	})
	for _, include := range []bool{false, true} {
		c, rec, resp, info := newResponsesChatTestContext(t, role+text+tool+"data: [DONE]\n\n", true)
		info.ShouldIncludeUsage = include
		usage, apiErr := OaiStreamHandler(c, info, resp)
		require.Nil(t, apiErr)
		require.NotNil(t, usage)
		assert.Equal(t, 8, usage.TotalTokens)
		got := rec.Body.String()
		requireOrderedSubstrings(t, got, `"role":"assistant"`, `"content":"hello"`, `"vendor":7`, `"name":"find"`, `"finish_reason":"tool_calls"`, "data: [DONE]")
		assert.Equal(t, 1, strings.Count(got, `"name":"find"`))
		assert.Equal(t, include, strings.Contains(got, `"usage":`))
	}
	for _, tc := range []struct {
		name, body   string
		waive, retry bool
	}{
		{"role only", role, false, true},
		{"waived prompt", role + input, true, true},
		{"billed prompt", role + input, false, false},
		{"content delivered", role + text, true, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c, rec, resp, info := newResponsesChatTestContext(t, tc.body, true)
			info.ChannelSetting.NoChargeEmptyFailure = tc.waive
			usage, err := OaiStreamHandler(c, info, resp)
			if tc.retry {
				require.NotNil(t, err)
				assert.Equal(t, http.StatusBadGateway, err.StatusCode)
				assert.Empty(t, rec.Body.String())
				return
			}
			require.Nil(t, err)
			require.NotNil(t, usage)
			if tc.body == role+input {
				assert.Equal(t, 17, usage.PromptTokens)
			} else {
				assert.Contains(t, rec.Body.String(), "hello")
			}
			assert.Contains(t, rec.Body.String(), `"error"`)
			assert.NotContains(t, rec.Body.String(), "[DONE]")
		})
	}
}

func TestOpenAICompatibleCacheLocation(t *testing.T) {
	for _, tc := range []struct {
		raw  string
		want int
	}{
		{`{"prompt_tokens":591,"cached_tokens":512}`, 512},
		{`{"prompt_tokens":591,"cached_tokens":600}`, 0},
		{`{"prompt_tokens":591,"cached_tokens":512,"prompt_tokens_details":{"cached_tokens":0}}`, 0},
		{`{"prompt_tokens":591,"cached_tokens":512,"prompt_tokens_details":{"cached_tokens":140}}`, 140},
	} {
		data := `{"choices":[],"usage":` + tc.raw + "}"
		_, _, _, info := newResponsesChatTestContext(t, data, true)
		info.ChannelType = constant.ChannelTypeOpenAI
		var names []string
		observeStreamChoices(info, data, map[string]struct{}{}, &names)
		require.NotNil(t, info.Generation.Usage)
		assert.Equal(t, tc.want, info.Generation.Usage.PromptTokensDetails.CachedTokens)
		var usage dto.Usage
		require.NoError(t, common.UnmarshalJsonStr(tc.raw, &usage))
		applyUsagePostProcessing(info, &usage, []byte(data))
		assert.Equal(t, tc.want, usage.PromptTokensDetails.CachedTokens)
	}
}

func TestNativeChatFirstFrameError(t *testing.T) {
	old := constant.StreamingTimeout
	constant.StreamingTimeout = 30
	t.Cleanup(func() { constant.StreamingTimeout = old })
	for _, tc := range []struct {
		code   string
		status int
	}{
		{"data_inspection_failed", http.StatusBadRequest},
		{"rate_limit_exceeded", http.StatusTooManyRequests},
		{"unavailable", http.StatusBadGateway},
	} {
		body := fmt.Sprintf(`data: {"error":{"code":%q,"message":"rejected"}}`+"\n\ndata: [DONE]\n\n", tc.code)
		c, rec, resp, info := newResponsesChatTestContext(t, body, true)
		info.ChannelType = constant.ChannelTypeAli
		usage, err := OaiStreamHandler(c, info, resp)
		require.NotNil(t, err)
		assert.Equal(t, tc.status, err.StatusCode)
		assert.Equal(t, tc.code, string(err.GetErrorCode()))
		assert.False(t, c.Writer.Written())
		assert.Empty(t, rec.Body.String())
		assert.Nil(t, usage)
	}
}

func TestStreamUsageFollowingUpstream(t *testing.T) {
	previousTimeout := constant.StreamingTimeout
	constant.StreamingTimeout = 30
	t.Cleanup(func() { constant.StreamingTimeout = previousTimeout })
	for _, raw := range []string{"", `,"usage":{"prompt_tokens":2,"completion_tokens":1,"total_tokens":3}`} {
		body := `data: {"choices":[{"index":0,"delta":{"content":"a"},"finish_reason":"stop"}]` + raw + "}\n\ndata: [DONE]\n\n"
		c, rec, resp, info := newResponsesChatTestContext(t, body, true)
		info.ShouldIncludeUsage = true
		info.FollowStreamUsage = true
		usage, apiErr := OaiStreamHandler(c, info, resp)
		require.Nil(t, apiErr)
		require.NotNil(t, usage)
		assert.Equal(t, raw != "", strings.Contains(rec.Body.String(), `"usage"`))
		assert.Contains(t, rec.Body.String(), "[DONE]")
		if raw != "" {
			assert.Equal(t, 3, usage.TotalTokens)
		}
	}
}
