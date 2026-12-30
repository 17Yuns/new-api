package relay

import (
	"bytes"
	"encoding/json"
	"fmt"
	"github.com/MoeForge/moego/ojson"
	"io"
	"net/http"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/logger"
	relaychannel "github.com/QuantumNous/new-api/relay/channel"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/relay/requestplugin"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/setting/model_setting"
	"github.com/gin-gonic/gin"
)

// normalizeReasoningSummaries moves only unambiguous historical summaries.
// Keep the original request and the raw JSON of unrelated items for retries.
func normalizeReasoningSummaries(input []byte) ([]byte, bool) {
	if !bytes.Contains(input, []byte("summary_text")) {
		return input, false
	}
	var items []json.RawMessage
	if common.Unmarshal(input, &items) != nil {
		return input, false
	}
	changed := false
	for i, item := range items {
		if ojson.GetBytesNoCopy(item, "type").Str != "reasoning" ||
			ojson.GetBytesNoCopy(item, "summary").Exists() || ojson.GetBytesNoCopy(item, "encrypted_content").Exists() {
			continue
		}
		content := ojson.GetBytesNoCopy(item, "content")
		if !content.IsArray() {
			continue
		}
		parts := content.Array()
		valid := len(parts) > 0
		for _, part := range parts {
			text := part.Get("text")
			if part.Get("type").Str != "summary_text" || text.Type != ojson.String || strings.TrimSpace(text.Str) == "" || part.Get("encrypted_content").Exists() {
				valid = false
				break
			}
		}
		if !valid {
			continue
		}
		without, err := ojson.DeleteBytes(item, "content")
		if err != nil {
			return input, false
		}
		moved, err := ojson.SetRawBytes(without, "summary", []byte(content.Raw))
		if err != nil {
			return input, false
		}
		items[i] = moved
		changed = true
	}
	if !changed {
		return input, false
	}
	normalized, err := common.Marshal(items)
	if err != nil {
		return input, false
	}
	return normalized, true
}

// PrepareResponsesRequest applies the same model, conversion and channel rules
// for HTTP and WebSocket requests. The caller closes closer after the attempt;
// passthrough bodies remain owned by the incoming request's BodyStorage.
// The returned adaptor retains route/conversion state for DoRequest/DoResponse.
func PrepareResponsesRequest(c *gin.Context, info *relaycommon.RelayInfo, req *dto.OpenAIResponsesRequest) (relaychannel.Adaptor, common.ReplayableBody, io.Closer, *types.NewAPIError) {
	info.InitChannelMeta(c)
	if info.RelayMode == relayconstant.RelayModeResponsesCompact &&
		!common.SupportsResponsesCompact(info.ChannelType, info.ApiType) {
		return nil, nil, nil, types.NewErrorWithStatusCode(
			fmt.Errorf("unsupported endpoint %q for api type %d", "/v1/responses/compact", info.ApiType),
			types.ErrorCodeInvalidRequest,
			http.StatusBadRequest,
			types.ErrOptionWithSkipRetry(),
		)
	}

	request, err := common.DeepCopy(req)
	if err != nil {
		return nil, nil, nil, types.NewError(fmt.Errorf("failed to copy responses request: %w", err), types.ErrorCodeInvalidRequest, types.ErrOptionWithSkipRetry())
	}
	if err := helper.ModelMappedHelper(c, info, request); err != nil {
		return nil, nil, nil, types.NewError(err, types.ErrorCodeChannelModelMappedError, types.ErrOptionWithSkipRetry())
	}
	if err := helper.ApplyReasoningModelSuffix(c, info, request); err != nil {
		return nil, nil, nil, newConvertRequestFailedError(c, info, err)
	}

	adaptor := GetAdaptor(info.ApiType)
	if adaptor == nil {
		return nil, nil, nil, types.NewError(fmt.Errorf("invalid api type: %d", info.ApiType), types.ErrorCodeInvalidApiType, types.ErrOptionWithSkipRetry())
	}
	adaptor.Init(info)
	info.ReasoningSummaryRejected = false
	converted, eligible := normalizeReasoningSummaries(request.Input)
	convert := info.ChannelSetting.ResponsesReasoningSummary || info.ConvertReasoningSummary
	info.ReasoningSummaryEligible = eligible && !convert
	if eligible && convert {
		request.Input = converted
	}
	if model_setting.GetGlobalSettings().PassThroughRequestEnabled || info.ChannelSetting.PassThroughBodyEnabled {
		storage, err := common.GetBodyStorage(c)
		if err != nil {
			return nil, nil, nil, types.NewError(err, types.ErrorCodeReadRequestBodyFailed, types.ErrOptionWithSkipRetry())
		}
		if apiErr := requestplugin.PassThrough(c, info, storage); apiErr != nil {
			return nil, nil, nil, apiErr
		}
		if convert && eligible {
			raw, err := storage.Bytes()
			if err != nil {
				return nil, nil, nil, types.NewError(err, types.ErrorCodeReadRequestBodyFailed, types.ErrOptionWithSkipRetry())
			}
			data, err := ojson.SetRawBytes(raw, "input", converted)
			if err != nil {
				return nil, nil, nil, newConvertRequestFailedError(c, info, err)
			}
			body, closer, err := relaycommon.NewOutboundJSONBody(data)
			if err != nil {
				return nil, nil, nil, newConvertRequestFailedError(c, info, err)
			}
			return adaptor, body, closer, nil
		}
		body := common.NewReplayableBodyReader(storage)
		return adaptor, body, io.NopCloser(body), nil
	}

	if prompt := info.ChannelSetting.SystemPrompt; prompt != "" {
		var current string
		if len(request.Instructions) > 0 && common.Unmarshal(request.Instructions, &current) != nil {
			// Structured instructions cannot be concatenated as plain text.
			if info.ChannelSetting.SystemPromptOverride {
				var instructions []json.RawMessage
				if err := common.Unmarshal(request.Instructions, &instructions); err != nil {
					return nil, nil, nil, newConvertRequestFailedError(c, info, fmt.Errorf("invalid Responses instructions"))
				}
				first, marshalErr := common.Marshal(map[string]string{"role": "system", "content": prompt})
				if marshalErr != nil {
					return nil, nil, nil, newConvertRequestFailedError(c, info, marshalErr)
				}
				request.Instructions, err = common.Marshal(append([]json.RawMessage{first}, instructions...))
				common.SetContextKey(c, constant.ContextKeySystemPromptOverride, true)
			}
		} else if strings.TrimSpace(current) == "" || info.ChannelSetting.SystemPromptOverride {
			if current != "" {
				common.SetContextKey(c, constant.ContextKeySystemPromptOverride, true)
				prompt += "\n" + current
			}
			request.Instructions, err = common.Marshal(prompt)
		}
		if err != nil {
			return nil, nil, nil, newConvertRequestFailedError(c, info, err)
		}
	}
	convertedRequest, err := adaptor.ConvertOpenAIResponsesRequest(c, info, *request)
	if err != nil {
		return nil, nil, nil, newConvertRequestFailedError(c, info, err)
	}
	relaycommon.AppendRequestConversionFromRequest(info, convertedRequest)
	jsonData, err := common.Marshal(convertedRequest)
	if err != nil {
		return nil, nil, nil, types.NewError(err, types.ErrorCodeConvertRequestFailed, types.ErrOptionWithSkipRetry())
	}
	jsonData, err = relaycommon.RemoveDisabledFields(jsonData, info.ChannelOtherSettings, info.ChannelSetting.PassThroughBodyEnabled)
	if err != nil {
		return nil, nil, nil, types.NewError(err, types.ErrorCodeConvertRequestFailed, types.ErrOptionWithSkipRetry())
	}
	jsonData, apiErr := requestplugin.Outbound(c, info, jsonData)
	if apiErr != nil {
		return nil, nil, nil, apiErr
	}
	if len(info.ParamOverride) > 0 {
		jsonData, err = relaycommon.ApplyParamOverrideWithRelayInfo(jsonData, info)
		if err != nil {
			return nil, nil, nil, newAPIErrorFromParamOverride(err)
		}
	}
	if finalizer, ok := adaptor.(relaychannel.ResponsesRequestFinalizer); ok {
		jsonData, err = finalizer.FinalizeResponsesRequest(info, jsonData)
		if err != nil {
			return nil, nil, nil, newConvertRequestFailedError(c, info, err)
		}
	}
	if jsonData, apiErr = finalizeTextRequest(c, info, adaptor, jsonData); apiErr != nil {
		return nil, nil, nil, apiErr
	}

	logger.LogDebug(c, "requestBody: %s", jsonData)
	body, closer, err := relaycommon.NewOutboundJSONBody(jsonData)
	if err != nil {
		return nil, nil, nil, types.NewError(err, types.ErrorCodeConvertRequestFailed, types.ErrOptionWithSkipRetry())
	}
	return adaptor, body, closer, nil
}
