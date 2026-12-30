package xai

import (
	"io"
	"math"
	"net/http"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/relay/channel/openai"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/service"

	"github.com/gin-gonic/gin"
)

// In the Chat API, completion_tokens excludes reasoning, while total_tokens
// includes it. Responses already reports inclusive output_tokens.
func normalizeChatUsage(usage *dto.Usage) {
	usage.PromptTokens = max(usage.PromptTokens, 0)
	reasoning := max(usage.CompletionTokenDetails.ReasoningTokens, 0)
	if usage.TotalTokens > usage.PromptTokens {
		usage.CompletionTokens = usage.TotalTokens - usage.PromptTokens
	} else {
		available := math.MaxInt - usage.PromptTokens
		visible := min(max(0, usage.CompletionTokens), available)
		usage.CompletionTokens = visible + min(reasoning, available-visible)
		usage.TotalTokens = usage.PromptTokens + usage.CompletionTokens
	}
	usage.CompletionTokenDetails.ReasoningTokens = min(reasoning, usage.CompletionTokens)
	usage.CompletionTokenDetails.TextTokens = usage.CompletionTokens - usage.CompletionTokenDetails.ReasoningTokens
}

func xAIStreamHandler(c *gin.Context, info *relaycommon.RelayInfo, resp *http.Response) (*dto.Usage, *types.NewAPIError) {
	usage := &dto.Usage{}
	var responseTextBuilder strings.Builder
	var toolCount int
	var containStreamUsage bool

	helper.SetEventStreamHeaders(c)

	helper.StreamScannerHandler(c, resp, info, func(data string, sr *helper.StreamResult) {
		var xAIResp dto.ChatCompletionsStreamResponse
		if err := common.UnmarshalJsonStr(data, &xAIResp); err != nil {
			common.SysLog(common.LogText("error unmarshalling stream response: %s", err.Error()))
			sr.Error(err)
			return
		}

		openai.ObserveChatStreamOutcome(info, data)
		// 把 xAI 的usage转换为 OpenAI 的usage
		if xAIResp.Usage != nil {
			info.ApplyVendorToolUsage(common.StringToByteSlice(data))
			normalizeChatUsage(xAIResp.Usage)
			if xAIResp.Usage.TotalTokens > 0 {
				containStreamUsage = true
				*usage = *xAIResp.Usage
			}
		}
		_ = openai.ProcessStreamResponse(xAIResp, &responseTextBuilder, &toolCount)
		if err := helper.ObjectData(c, &xAIResp); err != nil {
			common.SysLog(err.Error())
			sr.Error(err)
		}
	})

	info.StreamStatus.RequireTerminal()
	if !containStreamUsage {
		usage = service.ResponseText2Usage(c, responseTextBuilder.String(), info.UpstreamModelName, info.GetEstimatePromptTokens())
		usage.CompletionTokens += toolCount * 7
		usage.TotalTokens = usage.PromptTokens + usage.CompletionTokens
	}

	helper.Done(c)
	service.CloseResponseBodyGracefully(resp)
	return usage, nil
}

func xAIHandler(c *gin.Context, info *relaycommon.RelayInfo, resp *http.Response) (*dto.Usage, *types.NewAPIError) {
	defer service.CloseResponseBodyGracefully(resp)

	responseBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, types.NewError(err, types.ErrorCodeBadResponseBody)
	}
	var xaiResponse ChatCompletionResponse
	err = common.Unmarshal(responseBody, &xaiResponse)
	if err != nil {
		return nil, types.NewError(err, types.ErrorCodeBadResponseBody)
	}
	openai.ObserveChatOutcome(c, info, responseBody, xaiResponse.Choices, xaiResponse.Usage)
	if xaiResponse.Usage != nil {
		info.ApplyVendorToolUsage(responseBody)
		normalizeChatUsage(xaiResponse.Usage)
	}

	// new body
	encodeJson, err := common.Marshal(xaiResponse)
	if err != nil {
		return nil, types.NewError(err, types.ErrorCodeBadResponseBody)
	}

	service.IOCopyBytesGracefully(c, resp, encodeJson)

	if xaiResponse.Usage != nil && xaiResponse.Usage.TotalTokens > 0 {
		return xaiResponse.Usage, nil
	}
	// 缺少 usage 时，已交付的内容仍要计费。估算只用于结算，保留响应里的 null。
	if !info.Generation.HasOutput && info.Generation.JSONUnfinished {
		return &dto.Usage{}, nil
	}
	var output strings.Builder
	for _, choice := range xaiResponse.Choices {
		output.WriteString(choice.Message.StringContent())
		output.WriteString(choice.Message.GetReasoningContent())
		for _, tool := range choice.Message.ParseToolCalls() {
			output.WriteString(tool.Function.Name)
			output.WriteString(tool.Function.Arguments)
		}
	}
	return service.ResponseText2Usage(c, output.String(), info.UpstreamModelName, info.GetEstimatePromptTokens()), nil
}
