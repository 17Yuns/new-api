package relay

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/service"

	"github.com/gin-gonic/gin"
)

func AudioHelper(c *gin.Context, info *relaycommon.RelayInfo) (newAPIError *types.NewAPIError) {
	info.InitChannelMeta(c)

	audioReq, ok := info.Request.(*dto.AudioRequest)
	if !ok {
		return types.NewError(errors.New("invalid request type"), types.ErrorCodeInvalidRequest, types.ErrOptionWithSkipRetry())
	}

	request, err := common.DeepCopy(audioReq)
	if err != nil {
		return types.NewError(fmt.Errorf("failed to copy request to AudioRequest: %w", err), types.ErrorCodeInvalidRequest, types.ErrOptionWithSkipRetry())
	}

	err = helper.ModelMappedHelper(c, info, request)
	if err != nil {
		return types.NewError(err, types.ErrorCodeChannelModelMappedError, types.ErrOptionWithSkipRetry())
	}

	adaptor := GetAdaptor(info.ApiType)
	if adaptor == nil {
		return types.NewError(fmt.Errorf("invalid api type: %d", info.ApiType), types.ErrorCodeInvalidApiType, types.ErrOptionWithSkipRetry())
	}
	adaptor.Init(info)

	ioReader, err := adaptor.ConvertAudioRequest(c, info, *request)
	if err != nil {
		return types.NewError(err, types.ErrorCodeConvertRequestFailed, types.ErrOptionWithSkipRetry())
	}

	// Speech adaptors emit JSON. Transcription and translation emit
	// multipart bodies and must keep their file bytes and boundary intact.
	if info.RelayMode == relayconstant.RelayModeAudioSpeech && len(info.ParamOverride) > 0 && ioReader != nil {
		raw, err := io.ReadAll(ioReader)
		if err != nil {
			return types.NewError(err, types.ErrorCodeReadRequestBodyFailed, types.ErrOptionWithSkipRetry())
		}
		raw, err = relaycommon.ApplyParamOverrideWithRelayInfo(raw, info)
		if err != nil {
			return newAPIErrorFromParamOverride(err)
		}
		// The response decoder and duration estimator must see the wire
		// format. Preserve the client's request if another channel is tried.
		var output struct {
			ResponseFormat string `json:"response_format"`
			StreamFormat   string `json:"stream_format"`
		}
		if err := common.Unmarshal(raw, &output); err != nil {
			return newAPIErrorFromParamOverride(err)
		}
		request.ResponseFormat = output.ResponseFormat
		request.StreamFormat = output.StreamFormat
		originalStream := info.IsStream
		info.IsStream = request.IsStream(c.Request)
		info.Request = request
		defer func() {
			info.Request = audioReq
			info.IsStream = originalStream
		}()
		ioReader = bytes.NewReader(raw)
	}

	audioTaskAction := constant.TaskActionAudioSpeech
	audioTaskInput := request.Input
	switch info.RelayMode {
	case relayconstant.RelayModeAudioTranscription:
		audioTaskAction = constant.TaskActionAudioTranscription
	case relayconstant.RelayModeAudioTranslation:
		audioTaskAction = constant.TaskActionAudioTranslation
	}
	if audioTaskInput == "" {
		audioTaskInput = common.GetContextKeyString(c, constant.ContextKeyAudioPrompt)
	}
	service.TrackSyncMediaTask(c, info, audioTaskAction, audioTaskInput)

	resp, err := adaptor.DoRequest(c, info, ioReader)
	if err != nil {
		return types.NewOpenAIError(err, types.ErrorCodeDoRequestFailed, http.StatusInternalServerError)
	}
	statusCodeMappingStr := c.GetString("status_code_mapping")

	var httpResp *http.Response
	if resp != nil {
		httpResp = resp.(*http.Response)
		if httpResp.StatusCode != http.StatusOK {
			newAPIError = service.RelayErrorHandler(c.Request.Context(), httpResp, false)
			// reset status code 重置状态码
			service.ResetStatusCode(newAPIError, statusCodeMappingStr)
			return newAPIError
		}
	}

	usage, newAPIError := adaptor.DoResponse(c, httpResp, info)
	if newAPIError != nil {
		// reset status code 重置状态码
		service.ResetStatusCode(newAPIError, statusCodeMappingStr)
		return newAPIError
	}
	if usage.(*dto.Usage).CompletionTokenDetails.AudioTokens > 0 || usage.(*dto.Usage).PromptTokensDetails.AudioTokens > 0 {
		service.PostAudioConsumeQuota(c, info, usage.(*dto.Usage), nil)
	} else {
		service.PostTextConsumeQuota(c, info, usage.(*dto.Usage), nil)
	}

	return nil
}
