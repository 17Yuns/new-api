package helper

import (
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"

	rootcommon "github.com/QuantumNous/new-api/common"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/setting/model_setting"
	hostreasoning "github.com/QuantumNous/new-api/setting/reasoning"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
	"github.com/tidwall/sjson"
)

func ModelMappedHelper(c *gin.Context, info *relaycommon.RelayInfo, request dto.Request) error {
	if info.ChannelMeta == nil {
		info.ChannelMeta = &relaycommon.ChannelMeta{}
	}

	// map model name
	modelMapping := c.GetString("model_mapping")
	if modelMapping != "" && modelMapping != "{}" {
		modelMap := make(map[string]string)
		err := rootcommon.Unmarshal([]byte(modelMapping), &modelMap)
		if err != nil {
			return fmt.Errorf("unmarshal_model_mapping_failed")
		}

		mapped, err := ResolveMappedModel(info.OriginModelName, modelMap)
		if err != nil {
			return err
		}
		info.IsModelMapped = mapped != info.OriginModelName
		if info.IsModelMapped {
			info.UpstreamModelName = mapped
		}
		if !info.ChannelSetting.PassThroughBodyEnabled && !model_setting.GetGlobalSettings().PassThroughRequestEnabled {
			switch req := request.(type) {
			case *dto.ClaudeRequest:
				if tools, ok := req.Tools.(json.RawMessage); ok {
					req.Tools, err = mapToolModels(tools, modelMap)
				}
			case *dto.OpenAIResponsesRequest:
				req.Tools, err = mapToolModels(req.Tools, modelMap)
			}
			if err != nil {
				return err
			}
		}
	}

	if request != nil {
		request.SetModelName(info.UpstreamModelName)
	}
	return nil
}

// ResolveMappedModel follows the channel's mapping chain, including reasoning suffixes.
func ResolveMappedModel(name string, mapping map[string]string) (string, error) {
	seen := make(map[string]bool)
	for {
		next := mapping[name]
		if next == "" {
			next = mapping[hostreasoning.BaseModelName(name)]
		}
		if next == "" || next == name {
			return name, nil
		}
		if seen[next] {
			return "", errors.New("model_mapping_contains_cycle")
		}
		seen[name] = true
		name = next
	}
}

// Patch only the model selector on provider tools. Re-encoding the entire
// array can disturb strict input-schema property order on Claude.
func mapToolModels(tools json.RawMessage, mapping map[string]string) (json.RawMessage, error) {
	if len(tools) == 0 || rootcommon.GetJsonType(tools) != "array" {
		return tools, nil
	}
	out := tools
	for i, tool := range gjson.ParseBytes(tools).Array() {
		kind := tool.Get("type").String()
		if kind != "image_generation" && !strings.HasPrefix(kind, "advisor_") {
			continue
		}
		model := tool.Get("model")
		if model.Type != gjson.String || model.Str == "" {
			continue
		}
		name, err := ResolveMappedModel(model.Str, mapping)
		if err != nil {
			return tools, err
		}
		if name == model.Str {
			continue
		}
		out, err = sjson.SetBytes(out, strconv.Itoa(i)+".model", name)
		if err != nil {
			return tools, err
		}
	}
	return out, nil
}
