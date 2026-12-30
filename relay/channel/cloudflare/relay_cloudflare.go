package cloudflare

import (
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/MoeForge/moego/ojson"
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/relay/channel/openai"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/service"
	"github.com/samber/lo"

	"github.com/gin-gonic/gin"
)

func convertCf2CompletionsRequest(textRequest dto.GeneralOpenAIRequest) *CfRequest {
	p, _ := textRequest.Prompt.(string)
	return &CfRequest{
		Prompt:      p,
		MaxTokens:   textRequest.GetMaxTokens(),
		Stream:      lo.FromPtrOr(textRequest.Stream, false),
		Temperature: textRequest.Temperature,
	}
}

func cfStreamHandler(c *gin.Context, info *relaycommon.RelayInfo, resp *http.Response) (*types.NewAPIError, *dto.Usage) {
	defer helper.CloseStreamOnCancel(c.Request.Context(), resp.Body)()
	scanner := helper.NewStreamScanner(resp.Body)
	defer helper.TrackGenerationStream(c, info, scanner)()

	helper.SetEventStreamHeaders(c)
	id := helper.GetResponseID(c)
	var responseText strings.Builder
	var reported *dto.Usage
	isFirst := true

	for scanner.Scan() {
		data := scanner.Text()
		data, ok := strings.CutPrefix(data, "data:")
		if !ok {
			continue
		}
		data = strings.TrimSpace(data)

		if data == "[DONE]" {
			info.StreamStatus.SetEndReason(relaycommon.StreamEndReasonDone, nil)
			break
		}

		openai.ObserveChatStreamOutcome(info, data)
		var response dto.ChatCompletionsStreamResponse
		err := common.UnmarshalJsonStr(data, &response)
		if err != nil {
			logger.LogError(c, common.LogText("error_unmarshalling_stream_response: %s", err.Error()))
			continue
		}
		if response.Usage != nil {
			reported = dto.MergeUsageNonZero(reported, response.Usage)
			if len(response.Choices) == 0 && !ojson.Get(data, "error").Exists() {
				continue
			}
		}
		for _, choice := range response.Choices {
			responseText.WriteString(choice.Delta.GetContentString())
			responseText.WriteString(choice.Delta.GetReasoningContent())
		}
		// Preserve vendor fields and mixed finish chunks. Only publish one
		// normalized usage frame when the client requested it.
		data, err = ojson.Delete(data, "usage")
		if err == nil {
			data, err = ojson.Set(data, "id", id)
		}
		if err == nil {
			data, err = ojson.Set(data, "model", info.UpstreamModelName)
		}
		if err == nil {
			err = helper.StringData(c, data)
		}
		if isFirst && info.Generation.HasOutput {
			isFirst = false
			info.FirstResponseTime = time.Now()
		}
		if err != nil {
			logger.LogError(c, common.LogText("error_rendering_stream_response: %s", err.Error()))
		}
	}

	if err := scanner.Err(); err != nil {
		logger.LogError(c, common.LogText("error_scanning_stream_response: %s", err.Error()))
	}
	usage := reported
	if !service.ValidUsage(usage) {
		usage = service.ResponseText2Usage(c, responseText.String(), info.UpstreamModelName, info.GetEstimatePromptTokens())
	}
	if info.ShouldIncludeUsage && !info.FollowStreamUsage {
		response := helper.GenerateFinalUsageResponse(id, info.StartTime.Unix(), info.UpstreamModelName, *usage)
		err := helper.ObjectData(c, response)
		if err != nil {
			logger.LogError(c, common.LogText("error_rendering_final_usage_response: %s", err.Error()))
		}
	}
	helper.Done(c)
	return nil, usage
}

func cfHandler(c *gin.Context, info *relaycommon.RelayInfo, resp *http.Response) (*types.NewAPIError, *dto.Usage) {
	defer service.CloseResponseBodyGracefully(resp)
	responseBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return types.NewError(err, types.ErrorCodeBadResponseBody), nil
	}
	var response dto.TextResponse
	err = common.Unmarshal(responseBody, &response)
	if err != nil {
		return types.NewError(err, types.ErrorCodeBadResponseBody), nil
	}
	openai.ObserveChatOutcome(c, info, responseBody, response.Choices, &response.Usage)
	response.Model = info.UpstreamModelName
	usage := &response.Usage
	if !service.ValidUsage(usage) {
		var text strings.Builder
		for _, choice := range response.Choices {
			text.WriteString(choice.Message.StringContent())
			text.WriteString(choice.Message.GetReasoningContent())
		}
		usage = service.ResponseText2Usage(c, text.String(), info.UpstreamModelName, info.GetEstimatePromptTokens())
		response.Usage = *usage
	}
	response.Id = helper.GetResponseID(c)
	jsonResponse, err := common.Marshal(response)
	if err != nil {
		return types.NewError(err, types.ErrorCodeBadResponseBody), nil
	}
	c.Writer.Header().Set("Content-Type", "application/json")
	c.Writer.WriteHeader(resp.StatusCode)
	_, _ = c.Writer.Write(jsonResponse)
	return nil, usage
}

func cfSTTHandler(c *gin.Context, info *relaycommon.RelayInfo, resp *http.Response) (*types.NewAPIError, *dto.Usage) {
	var cfResp CfAudioResponse
	defer service.CloseResponseBodyGracefully(resp)
	responseBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return types.NewError(err, types.ErrorCodeBadResponseBody), nil
	}
	err = common.Unmarshal(responseBody, &cfResp)
	if err != nil {
		return types.NewError(err, types.ErrorCodeBadResponseBody), nil
	}

	audioResp := &dto.AudioResponse{
		Text: cfResp.Result.Text,
	}

	jsonResponse, err := common.Marshal(audioResp)
	if err != nil {
		return types.NewError(err, types.ErrorCodeBadResponseBody), nil
	}
	c.Writer.Header().Set("Content-Type", "application/json")
	c.Writer.WriteHeader(resp.StatusCode)
	_, _ = c.Writer.Write(jsonResponse)

	usage := service.ResponseText2Usage(c, cfResp.Result.Text, info.UpstreamModelName, info.GetEstimatePromptTokens())
	return nil, usage
}
