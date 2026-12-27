package common

import (
	"encoding/json"
	"strings"

	"github.com/MoeForge/moego/ojson"
	"github.com/QuantumNous/new-api/relaykit/dto"
	kitreasoning "github.com/QuantumNous/new-api/relaykit/relayconvert/reasoning"
	"github.com/QuantumNous/new-api/relaykit/types"
)

// ReasoningInfo captures the model-native reasoning/thinking controls sent on a
// request without collapsing distinct provider semantics (effort levels,
// adaptive thinking, token budgets, dynamic budgets, or on/off toggles).
type ReasoningInfo struct {
	Mode         string `json:"mode,omitempty"`
	Effort       string `json:"effort,omitempty"`
	BudgetTokens *int   `json:"budget_tokens,omitempty"`
	Deadline     string `json:"deadline,omitempty"`
	Source       string `json:"source,omitempty"`
}

func (r *ReasoningInfo) IsEmpty() bool {
	return r == nil || (r.Mode == "" && r.Effort == "" && r.BudgetTokens == nil && r.Deadline == "")
}

func (r *ReasoningInfo) Clone() *ReasoningInfo {
	if r == nil {
		return nil
	}
	cp := *r
	if r.BudgetTokens != nil {
		v := *r.BudgetTokens
		cp.BudgetTokens = &v
	}
	return &cp
}

func reasoningInfoFromRequest(request dto.Request) *ReasoningInfo {
	switch req := request.(type) {
	case *dto.GeneralOpenAIRequest:
		if req == nil {
			return nil
		}
		return reasoningInfoFromOpenAIChat(req)
	case *dto.OpenAIResponsesRequest:
		if req == nil {
			return nil
		}
		return reasoningInfoFromOpenAIResponses(req)
	case *dto.ClaudeRequest:
		if req == nil {
			return nil
		}
		return reasoningInfoFromClaude(req)
	case *dto.GeminiChatRequest:
		if req == nil || req.GenerationConfig.ThinkingConfig == nil {
			return nil
		}
		return reasoningInfoFromGemini(req.GenerationConfig.ThinkingConfig)
	default:
		return nil
	}
}

func reasoningInfoFromOpenAIChat(req *dto.GeneralOpenAIRequest) *ReasoningInfo {
	info := &ReasoningInfo{}
	if effort := strings.TrimSpace(req.ReasoningEffort); effort != "" {
		applyEffortValue(info, effort, "reasoning_effort")
	}
	if len(req.Reasoning) > 0 {
		mergeReasoningInfo(info, reasoningInfoFromReasoningObjectJSON(req.Reasoning))
	}
	if len(req.THINKING) > 0 {
		mergeReasoningInfo(info, reasoningInfoFromThinkingObjectJSON(req.THINKING, "thinking"))
	}
	if len(req.EnableThinking) > 0 || len(req.ThinkingBudget) > 0 {
		mergeReasoningInfo(info, reasoningInfoFromEnableAndBudget(req.EnableThinking, req.ThinkingBudget, "enable_thinking"))
	}
	if len(req.ThinkingTokenBudget) > 0 {
		if budget, ok := parseRawInt(req.ThinkingTokenBudget); ok {
			mergeReasoningInfo(info, reasoningInfoFromBudget(budget, "thinking_budget"))
		}
	}
	if len(req.Think) > 0 {
		mergeReasoningInfo(info, reasoningInfoFromThinkRaw(req.Think))
	}
	if len(req.ChatTemplateKwargs) > 0 {
		val := ojson.GetBytes(req.ChatTemplateKwargs, "enable_thinking")
		if val.Type == ojson.True {
			mergeReasoningInfo(info, &ReasoningInfo{Mode: "enabled", Source: "enable_thinking"})
		} else if val.Type == ojson.False {
			mergeReasoningInfo(info, &ReasoningInfo{Mode: "disabled", Source: "enable_thinking"})
		}
	}
	if len(req.ExtraBody) > 0 {
		mergeReasoningInfo(info, reasoningInfoFromExtraBody(req.ExtraBody))
	}
	if info.IsEmpty() {
		return nil
	}
	return info
}

func reasoningInfoFromOpenAIResponses(req *dto.OpenAIResponsesRequest) *ReasoningInfo {
	info := &ReasoningInfo{}
	if req.Reasoning != nil {
		if effort := strings.TrimSpace(req.Reasoning.Effort); effort != "" {
			applyEffortValue(info, effort, "reasoning.effort")
		}
		if len(req.Reasoning.Mode) > 0 {
			mergeReasoningInfo(info, reasoningInfoFromModeRaw(req.Reasoning.Mode))
		}
		if len(req.Reasoning.Persistent) > 0 {
			mergeReasoningInfo(info, reasoningInfoFromPersistentRaw(req.Reasoning.Persistent))
		}
		if len(req.Reasoning.Experimental) > 0 {
			if persistent := ojson.GetBytes(req.Reasoning.Experimental, "persistent"); persistent.Exists() {
				mergeReasoningInfo(info, reasoningInfoFromPersistentRaw([]byte(persistent.Raw)))
			}
		}
	}
	if len(req.EnableThinking) > 0 || len(req.ThinkingBudget) > 0 {
		mergeReasoningInfo(info, reasoningInfoFromEnableAndBudget(req.EnableThinking, req.ThinkingBudget, "enable_thinking"))
	}
	if info.IsEmpty() {
		return nil
	}
	return info
}

func mergeReasoningInfo(dst, src *ReasoningInfo) {
	if dst == nil || src == nil || src.IsEmpty() {
		return
	}
	if src.Mode != "" {
		if src.Mode == "disabled" || src.Mode == "persistent" || dst.Mode == "" {
			dst.Mode = src.Mode
		}
	}
	if src.Effort != "" && dst.Effort == "" {
		dst.Effort = src.Effort
	}
	if src.BudgetTokens != nil && dst.BudgetTokens == nil {
		v := *src.BudgetTokens
		dst.BudgetTokens = &v
	}
	if src.Deadline != "" && dst.Deadline == "" {
		dst.Deadline = src.Deadline
	}
	if src.Source != "" && (dst.Source == "" || src.Mode == "disabled" || src.Mode == "persistent") {
		dst.Source = src.Source
	}
}

func applyEffortValue(info *ReasoningInfo, rawEffort, source string) {
	effort := strings.TrimSpace(rawEffort)
	if effort == "" {
		return
	}
	if strings.EqualFold(effort, "persistent") {
		info.Mode = "persistent"
		info.Source = "reasoning.persistent"
		return
	}
	info.Effort = canonicalEffortOrRaw(effort)
	info.Source = source
}

func reasoningInfoFromModeRaw(raw json.RawMessage) *ReasoningInfo {
	val := ojson.ParseBytes(raw)
	switch val.Type {
	case ojson.String:
		mode := strings.ToLower(strings.TrimSpace(val.String()))
		if mode == "" {
			return nil
		}
		return &ReasoningInfo{Mode: mode, Source: "reasoning.mode"}
	case ojson.JSON:
		if !val.IsObject() {
			return nil
		}
		info := &ReasoningInfo{}
		if mode, ok := firstStringValue(raw, "type", "mode", "name"); ok && mode != "" {
			info.Mode = strings.ToLower(mode)
			info.Source = "reasoning.mode"
		}
		if deadline, ok := firstStringValue(raw, "deadline"); ok && deadline != "" {
			info.Deadline = deadline
			if info.Mode == "" {
				info.Mode = "persistent"
			}
			if info.Source == "" {
				info.Source = "reasoning.persistent"
			}
		}
		if info.IsEmpty() {
			return nil
		}
		return info
	default:
		return nil
	}
}

func reasoningInfoFromPersistentRaw(raw []byte) *ReasoningInfo {
	val := ojson.ParseBytes(raw)
	switch val.Type {
	case ojson.True:
		return &ReasoningInfo{Mode: "persistent", Source: "reasoning.persistent"}
	case ojson.JSON:
		if !val.IsObject() {
			return nil
		}
		if enabled := ojson.GetBytes(raw, "enabled"); enabled.Exists() && enabled.Type == ojson.False {
			return nil
		}
		info := &ReasoningInfo{Mode: "persistent", Source: "reasoning.persistent"}
		if deadline, ok := firstStringValue(raw, "deadline"); ok && deadline != "" {
			info.Deadline = deadline
		}
		return info
	case ojson.String:
		if s := strings.TrimSpace(val.String()); s != "" {
			return &ReasoningInfo{Mode: "persistent", Deadline: s, Source: "reasoning.persistent"}
		}
	}
	return nil
}

func reasoningInfoFromExtraBody(data []byte) *ReasoningInfo {
	info := &ReasoningInfo{}
	if res := ojson.GetBytes(data, "thinking"); res.Exists() && res.IsObject() {
		mergeReasoningInfo(info, reasoningInfoFromThinkingObjectJSON([]byte(res.Raw), "thinking"))
	}
	var enableRaw, budgetRaw json.RawMessage
	if res := ojson.GetBytes(data, "enable_thinking"); res.Exists() {
		enableRaw = json.RawMessage(res.Raw)
	}
	if res := ojson.GetBytes(data, "thinking_budget"); res.Exists() {
		budgetRaw = json.RawMessage(res.Raw)
	}
	mergeReasoningInfo(info, reasoningInfoFromEnableAndBudget(enableRaw, budgetRaw, "enable_thinking"))

	// Google Gemini OpenAI-compatible SDK passes extra_body.google.thinking_config
	for _, prefix := range []string{"google.thinking_config", "google.thinkingConfig"} {
		if level, ok := firstStringValue(data, prefix+".thinking_level", prefix+".thinkingLevel"); ok && level != "" {
			mergeReasoningInfo(info, &ReasoningInfo{Effort: canonicalEffortOrRaw(level), Source: "thinking_level"})
		}
		for _, path := range []string{prefix + ".thinking_budget", prefix + ".thinkingBudget"} {
			if budget := ojson.GetBytes(data, path); budget.Exists() && budget.Type == ojson.Number {
				mergeReasoningInfo(info, reasoningInfoFromBudget(int(budget.Int()), "thinking_budget"))
				break
			}
		}
	}
	if info.IsEmpty() {
		return nil
	}
	return info
}

func reasoningInfoFromClaude(req *dto.ClaudeRequest) *ReasoningInfo {
	info := &ReasoningInfo{}
	if effort := strings.TrimSpace(req.GetEfforts()); effort != "" {
		info.Effort = canonicalEffortOrRaw(effort)
		info.Source = "output_config"
	}
	if req.Thinking != nil {
		thinkingType := strings.ToLower(strings.TrimSpace(req.Thinking.Type))
		if thinkingType != "" {
			info.Mode = thinkingType
		}
		if req.Thinking.BudgetTokens != nil {
			v := *req.Thinking.BudgetTokens
			info.BudgetTokens = &v
			if info.Mode == "" {
				if v == 0 {
					info.Mode = "disabled"
				} else {
					info.Mode = "enabled"
				}
			}
			if info.Source == "" {
				info.Source = "thinking_budget"
			}
		} else if info.Source == "" && thinkingType != "" {
			info.Source = "thinking"
		}
	}
	if info.IsEmpty() {
		return nil
	}
	return info
}

func reasoningInfoFromGemini(config *dto.GeminiThinkingConfig) *ReasoningInfo {
	info := &ReasoningInfo{}
	if level := strings.TrimSpace(config.ThinkingLevel); level != "" {
		info.Effort = canonicalEffortOrRaw(level)
		info.Source = "thinking_level"
	}
	if config.ThinkingBudget != nil {
		v := *config.ThinkingBudget
		info.BudgetTokens = &v
		switch {
		case v == 0:
			info.Mode = "disabled"
		case v < 0:
			info.Mode = "dynamic"
		default:
			info.Mode = "enabled"
		}
		if info.Source == "" {
			info.Source = "thinking_budget"
		}
	}
	if info.IsEmpty() {
		return nil
	}
	return info
}

func reasoningInfoFromReasoningObjectJSON(data []byte) *ReasoningInfo {
	info := &ReasoningInfo{}
	if effort, ok := firstStringValue(data, "effort"); ok && effort != "" {
		applyEffortValue(info, effort, "reasoning.effort")
	}
	if mode := ojson.GetBytes(data, "mode"); mode.Exists() {
		mergeReasoningInfo(info, reasoningInfoFromModeRaw([]byte(mode.Raw)))
	}
	if persistent := ojson.GetBytes(data, "persistent"); persistent.Exists() {
		mergeReasoningInfo(info, reasoningInfoFromPersistentRaw([]byte(persistent.Raw)))
	}
	if persistent := ojson.GetBytes(data, "experimental.persistent"); persistent.Exists() {
		mergeReasoningInfo(info, reasoningInfoFromPersistentRaw([]byte(persistent.Raw)))
	}
	if budget := ojson.GetBytes(data, "max_tokens"); budget.Exists() && budget.Type == ojson.Number {
		v := int(budget.Int())
		info.BudgetTokens = &v
		if v == 0 {
			info.Mode = "disabled"
		} else if info.Mode == "" {
			info.Mode = "enabled"
		}
		if info.Source == "" {
			info.Source = "thinking_budget"
		}
	}
	if enabled := ojson.GetBytes(data, "enabled"); enabled.Exists() {
		if enabled.Type == ojson.False {
			info.Mode = "disabled"
			if info.Source == "" {
				info.Source = "reasoning"
			}
		} else if enabled.Type == ojson.True {
			if info.Mode == "" {
				info.Mode = "enabled"
			}
			if info.Source == "" {
				info.Source = "reasoning"
			}
		}
	}
	if info.IsEmpty() {
		return nil
	}
	return info
}

func reasoningInfoFromThinkingObjectJSON(data []byte, source string) *ReasoningInfo {
	info := &ReasoningInfo{}
	if t, ok := firstStringValue(data, "type"); ok && t != "" {
		info.Mode = strings.ToLower(t)
		info.Source = source
	}
	if budget := ojson.GetBytes(data, "budget_tokens"); budget.Exists() && budget.Type == ojson.Number {
		v := int(budget.Int())
		info.BudgetTokens = &v
		if info.Mode == "" {
			if v == 0 {
				info.Mode = "disabled"
			} else {
				info.Mode = "enabled"
			}
		}
		info.Source = "thinking_budget"
	}
	if info.IsEmpty() {
		return nil
	}
	return info
}

func reasoningInfoFromEnableAndBudget(enableRaw, budgetRaw json.RawMessage, source string) *ReasoningInfo {
	info := &ReasoningInfo{}
	if len(enableRaw) > 0 {
		val := ojson.ParseBytes(enableRaw)
		if val.Type == ojson.True {
			info.Mode = "enabled"
			info.Source = source
		} else if val.Type == ojson.False {
			info.Mode = "disabled"
			info.Source = source
		}
	}
	if len(budgetRaw) > 0 {
		if budget, ok := parseRawInt(budgetRaw); ok {
			info.BudgetTokens = &budget
			if info.Mode == "" {
				if budget == 0 {
					info.Mode = "disabled"
				} else if budget < 0 {
					info.Mode = "dynamic"
				} else {
					info.Mode = "enabled"
				}
			}
			info.Source = "thinking_budget"
		}
	}
	if info.IsEmpty() {
		return nil
	}
	return info
}

func reasoningInfoFromThinkRaw(raw json.RawMessage) *ReasoningInfo {
	val := ojson.ParseBytes(raw)
	switch val.Type {
	case ojson.True:
		return &ReasoningInfo{Mode: "enabled", Source: "think"}
	case ojson.False:
		return &ReasoningInfo{Mode: "disabled", Source: "think"}
	case ojson.String:
		if effort := strings.TrimSpace(val.String()); effort != "" {
			return &ReasoningInfo{Effort: canonicalEffortOrRaw(effort), Source: "think"}
		}
	}
	return nil
}

func reasoningInfoFromBudget(budget int, source string) *ReasoningInfo {
	mode := "enabled"
	if budget == 0 {
		mode = "disabled"
	} else if budget < 0 {
		mode = "dynamic"
	}
	v := budget
	return &ReasoningInfo{Mode: mode, BudgetTokens: &v, Source: source}
}

func parseRawInt(raw json.RawMessage) (int, bool) {
	val := ojson.ParseBytes(raw)
	if val.Type != ojson.Number {
		return 0, false
	}
	return int(val.Int()), true
}

func canonicalEffortOrRaw(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	if canonical, err := kitreasoning.ParseEffort(trimmed); err == nil {
		return string(canonical)
	}
	return trimmed
}

// ReasoningInfoFromJSON reads structured reasoning controls from an outgoing
// JSON payload of format (used after parameter overrides).
func ReasoningInfoFromJSON(format types.RelayFormat, data []byte) (*ReasoningInfo, bool) {
	switch format {
	case types.RelayFormatOpenAI:
		info := &ReasoningInfo{}
		if effort, ok := firstStringValue(data, "reasoning_effort"); ok && effort != "" {
			applyEffortValue(info, effort, "reasoning_effort")
		}
		if res := ojson.GetBytes(data, "reasoning"); res.Exists() && res.IsObject() {
			mergeReasoningInfo(info, reasoningInfoFromReasoningObjectJSON([]byte(res.Raw)))
		}
		if res := ojson.GetBytes(data, "thinking"); res.Exists() && res.IsObject() {
			mergeReasoningInfo(info, reasoningInfoFromThinkingObjectJSON([]byte(res.Raw), "thinking"))
		}
		var enableRaw, budgetRaw json.RawMessage
		if res := ojson.GetBytes(data, "enable_thinking"); res.Exists() {
			enableRaw = json.RawMessage(res.Raw)
		}
		if res := ojson.GetBytes(data, "thinking_budget"); res.Exists() {
			budgetRaw = json.RawMessage(res.Raw)
		}
		mergeReasoningInfo(info, reasoningInfoFromEnableAndBudget(enableRaw, budgetRaw, "enable_thinking"))
		if res := ojson.GetBytes(data, "extra_body"); res.Exists() && res.IsObject() {
			mergeReasoningInfo(info, reasoningInfoFromExtraBody([]byte(res.Raw)))
		}
		if !info.IsEmpty() {
			return info, true
		}
		return nil, false
	case types.RelayFormatOpenAIResponses:
		info := &ReasoningInfo{}
		if res := ojson.GetBytes(data, "reasoning"); res.Exists() && res.IsObject() {
			mergeReasoningInfo(info, reasoningInfoFromReasoningObjectJSON([]byte(res.Raw)))
		}
		var enableRaw, budgetRaw json.RawMessage
		if res := ojson.GetBytes(data, "enable_thinking"); res.Exists() {
			enableRaw = json.RawMessage(res.Raw)
		}
		if res := ojson.GetBytes(data, "thinking_budget"); res.Exists() {
			budgetRaw = json.RawMessage(res.Raw)
		}
		mergeReasoningInfo(info, reasoningInfoFromEnableAndBudget(enableRaw, budgetRaw, "enable_thinking"))
		if !info.IsEmpty() {
			return info, true
		}
		return nil, false
	case types.RelayFormatClaude:
		info := &ReasoningInfo{}
		if effort, ok := firstStringValue(data, "output_config.effort"); ok && effort != "" {
			info.Effort = canonicalEffortOrRaw(effort)
			info.Source = "output_config"
		}
		if t, ok := firstStringValue(data, "thinking.type"); ok && t != "" {
			info.Mode = strings.ToLower(t)
			if info.Source == "" {
				info.Source = "thinking"
			}
		}
		if budget := ojson.GetBytes(data, "thinking.budget_tokens"); budget.Exists() && budget.Type == ojson.Number {
			v := int(budget.Int())
			info.BudgetTokens = &v
			if info.Mode == "" {
				if v == 0 {
					info.Mode = "disabled"
				} else {
					info.Mode = "enabled"
				}
			}
			if info.Source == "" {
				info.Source = "thinking_budget"
			}
		}
		if !info.IsEmpty() {
			return info, true
		}
		return nil, false
	case types.RelayFormatGemini:
		info := &ReasoningInfo{}
		if level, ok := firstStringValue(data,
			"generationConfig.thinkingConfig.thinkingLevel",
			"generation_config.thinking_config.thinking_level",
		); ok && level != "" {
			info.Effort = canonicalEffortOrRaw(level)
			info.Source = "thinking_level"
		}
		for _, path := range []string{
			"generationConfig.thinkingConfig.thinkingBudget",
			"generation_config.thinking_config.thinking_budget",
		} {
			if budget := ojson.GetBytes(data, path); budget.Exists() && budget.Type == ojson.Number {
				v := int(budget.Int())
				info.BudgetTokens = &v
				switch {
				case v == 0:
					info.Mode = "disabled"
				case v < 0:
					info.Mode = "dynamic"
				default:
					info.Mode = "enabled"
				}
				if info.Source == "" {
					info.Source = "thinking_budget"
				}
				break
			}
		}
		if !info.IsEmpty() {
			return info, true
		}
		return nil, false
	default:
		return nil, false
	}
}

// EffectiveReasoningInfo returns the structured reasoning controls for logging,
// reconciling request-level controls, suffix-derived conversion intent, and
// any scalar ReasoningEffort overrides.
func (info *RelayInfo) EffectiveReasoningInfo() *ReasoningInfo {
	if info == nil {
		return nil
	}
	var merged *ReasoningInfo
	if info.ReasoningInfo != nil && !info.ReasoningInfo.IsEmpty() {
		merged = info.ReasoningInfo.Clone()
	}
	if state := info.ReasoningConversion; state != nil {
		if merged == nil {
			merged = &ReasoningInfo{Source: "suffix"}
		}
		if merged.Mode == "" && state.Mode != "" {
			merged.Mode = state.Mode
		}
		if merged.Effort == "" && state.Effort != "" {
			merged.Effort = canonicalEffortOrRaw(state.Effort)
		}
		if merged.BudgetTokens == nil && state.BudgetTokens != nil {
			v := *state.BudgetTokens
			merged.BudgetTokens = &v
			if merged.Mode == "" {
				switch {
				case v == 0:
					merged.Mode = "disabled"
				case v < 0:
					merged.Mode = "dynamic"
				default:
					merged.Mode = "enabled"
				}
			}
		}
	}
	if effort := strings.TrimSpace(info.ReasoningEffort); effort != "" {
		if merged == nil {
			merged = &ReasoningInfo{
				Effort: canonicalEffortOrRaw(effort),
				Source: "reasoning_effort",
			}
		} else if merged.Effort == "" && merged.Mode != "disabled" && merged.BudgetTokens == nil {
			merged.Effort = canonicalEffortOrRaw(effort)
		}
	}
	if merged == nil || merged.IsEmpty() {
		return nil
	}
	return merged
}
