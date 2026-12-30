package openai

import (
	"github.com/MoeForge/moego/ojson"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
)

// Only a reported whole count overrides output items. A reported zero is final.
func responsesWebSearchUsage(key string) func([]byte) map[string]int {
	return func(raw []byte) map[string]int {
		count := ojson.GetBytes(raw, "tool_usage.web_search.num_requests")
		if !count.Exists() {
			count = ojson.GetBytes(raw, "response.tool_usage.web_search.num_requests")
		}
		n, ok := relaycommon.ParseBillableToolCount(count)
		if !ok {
			return nil
		}
		if key == "bing_web_search" {
			// Azure replaces both OpenAI item counters with Bing transactions.
			return map[string]int{key: n, dto.BuildInToolWebSearch: 0, dto.BuildInToolWebSearchPreview: 0}
		}
		return map[string]int{key: n}
	}
}
