package xai

import (
	"github.com/MoeForge/moego/ojson"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
)

// Keep this flag local to one channel attempt. Once the server reports
// detailed units, a later aggregate-only frame must not charge them again.
type xaiToolUsage struct {
	detailedSearch bool
}

// Responses reports cumulative hosted tool counts. Some Chat gateways
// forward the same counters in server_tool_use. Do not infer calls from
// tool declarations, num_sources_used, or a sum across repeated snapshots.
func (u *xaiToolUsage) counts(raw []byte) map[string]int {
	usage := ojson.GetBytes(raw, "usage")
	if !usage.IsObject() {
		usage = ojson.GetBytes(raw, "response.usage")
	}
	details := usage.Get("server_side_tool_usage_details")
	if !details.IsObject() {
		details = usage.Get("server_tool_use")
	}
	if !details.IsObject() {
		return nil
	}

	counts := make(map[string]int)
	for _, field := range []struct{ name, tool string }{
		{"web_search_calls", dto.BuildInToolWebSearch},
		{"file_search_calls", dto.BuildInToolFileSearch},
		{"code_interpreter_calls", "code_interpreter"},
		{"document_search_calls", "document_search"},
		{"x_posts_fetched", "x_search_posts"},
		{"x_users_fetched", "x_search_profiles"},
		{"x_search_calls", "x_search"},
	} {
		if n, ok := relaycommon.ParseBillableToolCount(details.Get(field.name)); ok {
			counts[field.tool] = n
		}
	}
	if _, ok := counts[dto.BuildInToolWebSearch]; ok {
		counts[dto.BuildInToolWebSearchPreview] = 0
	}
	// Legacy calls have no built-in price. Use an operator's x_search price
	// only when the upstream does not report the newer billing units.
	_, posts := counts["x_search_posts"]
	_, profiles := counts["x_search_profiles"]
	u.detailedSearch = u.detailedSearch || posts || profiles
	if u.detailedSearch {
		counts["x_search"] = 0
	}
	return counts
}
