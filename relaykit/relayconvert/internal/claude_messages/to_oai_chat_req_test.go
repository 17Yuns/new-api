package claudemessages

import (
	"context"
	"testing"

	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/relayconvert/convmeta"
	"github.com/QuantumNous/new-api/relaykit/relayconvert/kitutil"
	"github.com/samber/lo"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestClaudeChatCacheControlByUpstream(t *testing.T) {
	const marker = `{"type":"ephemeral","ttl":"5m"}`
	req := dto.ClaudeRequest{
		Model:    "claude-test",
		Metadata: []byte(`{"user_id":"user-123"}`),
		System:   []dto.ClaudeMediaMessage{{Type: "text", Text: lo.ToPtr("rules"), CacheControl: []byte(marker)}},
		Messages: []dto.ClaudeMessage{{Role: "user", Content: []dto.ClaudeMediaMessage{
			{Type: "text", Text: lo.ToPtr("hello"), CacheControl: []byte(marker)},
			{Type: "text", Text: lo.ToPtr("world")},
		}}},
	}
	for _, tc := range []struct {
		name, model  string
		router, keep bool
	}{
		{"plain Chat", "gpt-4o", false, false},
		{"Claude name alone", "anthropic/claude-sonnet-4", false, false},
		{"OpenRouter Qwen", "qwen/qwen3-coder-plus", true, true},
		{"OpenRouter Gemini", "google/gemini-2.5-pro", true, true},
		{"OpenRouter GPT", "openai/gpt-5.6", true, true},
		{"strict Chat", "glm-5.2", false, false},
		{"OpenRouter Claude", "anthropic/claude-sonnet-4", true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			meta := &convmeta.Values{ChannelMetaAttached: true, UpstreamModelName: tc.model, Options: &convmeta.Options{OpenRouterDialect: tc.router}}
			got, err := ClaudeMessagesRequestToOpenAIChat(context.Background(), req, meta)
			require.NoError(t, err)
			require.Len(t, got.Messages, 2)
			assert.Empty(t, got.PromptCacheKey)
			for i, text := range []string{"rules", "hello"} {
				parts := got.Messages[i].ParseContent()
				require.NotEmpty(t, parts)
				assert.Equal(t, text, parts[0].Text)
				if tc.keep {
					assert.JSONEq(t, marker, string(parts[0].CacheControl))
				} else {
					assert.Empty(t, parts[0].CacheControl)
				}
			}
			parts := got.Messages[1].ParseContent()
			require.Len(t, parts, 2)
			assert.Equal(t, "world", parts[1].Text)
			assert.Empty(t, parts[1].CacheControl)
		})
	}
}

func TestClaudeToChatPreservesMidConversationSystem(t *testing.T) {
	req := dto.ClaudeRequest{Model: "claude-test", System: "first", Messages: []dto.ClaudeMessage{
		{Role: "user", Content: "ask"}, {Role: "assistant", Content: "answer"}, {Role: "system", Content: "later"}, {Role: "user", Content: "continue"},
	}}
	got, err := ClaudeMessagesRequestToOpenAIChat(t.Context(), req, &convmeta.Values{})
	require.NoError(t, err)
	require.Len(t, got.Messages, 5)
	for i, role := range []string{"system", "user", "assistant", "system", "user"} {
		assert.Equal(t, role, got.Messages[i].Role)
	}
	assert.Equal(t, "later", got.Messages[3].Content)
}

func TestOpenRouterUnmarkedSystemKeepsString(t *testing.T) {
	meta := &convmeta.Values{ChannelMetaAttached: true, UpstreamModelName: "qwen/qwen3-coder-plus", Options: &convmeta.Options{OpenRouterDialect: true}}
	req := dto.ClaudeRequest{Model: "qwen/qwen3-coder-plus", System: []dto.ClaudeMediaMessage{
		{Type: "text", Text: lo.ToPtr("one")}, {Type: "text", Text: lo.ToPtr(" two")},
	}}
	got, err := ClaudeMessagesRequestToOpenAIChat(t.Context(), req, meta)
	require.NoError(t, err)
	require.Len(t, got.Messages, 1)
	assert.Equal(t, "one two", got.Messages[0].Content)
}

func TestClaudeMessagesRequestToOpenAIChatToolResultContent(t *testing.T) {
	const imageData = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
	const dataURL = "data:image/png;base64," + imageData
	imageBlock := dto.ClaudeMediaMessage{
		Type:   "image",
		Source: &dto.ClaudeMessageSource{Type: "base64", MediaType: "image/png", Data: imageData},
	}
	textBlock := func(text string) dto.ClaudeMediaMessage {
		return dto.ClaudeMediaMessage{Type: "text", Text: lo.ToPtr(text)}
	}

	tests := []struct {
		name        string
		content     any
		wantContent string
		wantImages  []string
	}{
		{
			name:        "string passes through",
			content:     "done",
			wantContent: "done",
		},
		{
			name:        "text and image keep text on tool message",
			content:     []dto.ClaudeMediaMessage{textBlock("screenshot taken"), imageBlock},
			wantContent: "screenshot taken",
			wantImages:  []string{dataURL},
		},
		{
			name:        "image only uses placeholder",
			content:     []dto.ClaudeMediaMessage{imageBlock},
			wantContent: "[image]",
			wantImages:  []string{dataURL},
		},
		{
			name: "url image source is forwarded as is",
			content: []dto.ClaudeMediaMessage{{
				Type:   "image",
				Source: &dto.ClaudeMessageSource{Type: "url", Url: "https://example.com/shot.png"},
			}},
			wantContent: "[image]",
			wantImages:  []string{"https://example.com/shot.png"},
		},
		{
			name:        "text blocks join with newline",
			content:     []dto.ClaudeMediaMessage{textBlock("first"), textBlock(""), textBlock("second")},
			wantContent: "first\nsecond",
		},
		{
			name:        "unknown block keeps whole array",
			content:     []dto.ClaudeMediaMessage{textBlock("see doc"), {Type: "document", Data: "opaque"}},
			wantContent: `[{"type":"text","text":"see doc"},{"type":"document","data":"opaque"}]`,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := ClaudeMessagesRequestToOpenAIChat(context.Background(), dto.ClaudeRequest{
				Model:     "claude-test",
				MaxTokens: lo.ToPtr(uint(64)),
				Messages: []dto.ClaudeMessage{
					{Role: "user", Content: "take a screenshot"},
					{Role: "assistant", Content: []dto.ClaudeMediaMessage{
						{Type: "tool_use", Id: "toolu_1", Name: "screenshot", Input: map[string]any{}},
					}},
					{Role: "user", Content: []dto.ClaudeMediaMessage{
						{Type: "tool_result", ToolUseId: "toolu_1", Content: tt.content},
						textBlock("what do you see?"),
					}},
				},
			}, &convmeta.Values{})
			require.NoError(t, err)

			require.Len(t, got.Messages, 4)
			tool := got.Messages[2]
			assert.Equal(t, "tool", tool.Role)
			assert.Equal(t, "toolu_1", tool.ToolCallId)
			if tt.wantImages == nil && tt.wantContent[0] == '[' {
				assert.JSONEq(t, tt.wantContent, tool.StringContent())
			} else {
				assert.Equal(t, tt.wantContent, tool.StringContent())
			}

			user := got.Messages[3]
			assert.Equal(t, "user", user.Role)
			parts := user.ParseContent()
			require.Len(t, parts, len(tt.wantImages)+1)
			for i, wantURL := range tt.wantImages {
				assert.Equal(t, dto.ContentTypeImageURL, parts[i].Type)
				require.NotNil(t, parts[i].GetImageMedia())
				assert.Equal(t, wantURL, parts[i].GetImageMedia().Url)
			}
			assert.Equal(t, dto.ContentTypeText, parts[len(parts)-1].Type)
			assert.Equal(t, "what do you see?", parts[len(parts)-1].Text)
		})
	}
}

func TestClaudeMessagesRequestToOpenAIChatKeepsParallelToolResultsContiguous(t *testing.T) {
	const dataURL = "data:image/png;base64,iVBORw0KGgo="
	got, err := ClaudeMessagesRequestToOpenAIChat(context.Background(), dto.ClaudeRequest{
		Model:     "claude-test",
		MaxTokens: lo.ToPtr(uint(64)),
		Messages: []dto.ClaudeMessage{
			{Role: "user", Content: "screenshot and read the note"},
			{Role: "assistant", Content: []dto.ClaudeMediaMessage{
				{Type: "text", Text: lo.ToPtr("Let me look.")},
				{Type: "tool_use", Id: "toolu_shot", Name: "screenshot", Input: map[string]any{}},
				{Type: "tool_use", Id: "toolu_read", Name: "read_file", Input: map[string]any{"path": "note.txt"}},
			}},
			{Role: "user", Content: []dto.ClaudeMediaMessage{
				{Type: "tool_result", ToolUseId: "toolu_shot", Content: []dto.ClaudeMediaMessage{{
					Type:   "image",
					Source: &dto.ClaudeMessageSource{Type: "base64", MediaType: "image/png", Data: "iVBORw0KGgo="},
				}}},
				{Type: "tool_result", ToolUseId: "toolu_read", Content: "note contents"},
			}},
		},
	}, &convmeta.Values{})
	require.NoError(t, err)

	roles := make([]string, 0, len(got.Messages))
	for _, message := range got.Messages {
		roles = append(roles, message.Role)
	}
	assert.Equal(t, []string{"user", "assistant", "tool", "tool", "user"}, roles)
	assert.Len(t, got.Messages[1].ParseToolCalls(), 2)
	assert.Equal(t, "[image]", got.Messages[2].StringContent())
	assert.Equal(t, "toolu_shot", got.Messages[2].ToolCallId)
	assert.Equal(t, "note contents", got.Messages[3].StringContent())
	assert.NotContains(t, got.Messages[2].StringContent()+got.Messages[3].StringContent(), "base64")

	parts := got.Messages[4].ParseContent()
	require.Len(t, parts, 1)
	assert.Equal(t, dto.ContentTypeImageURL, parts[0].Type)
	require.NotNil(t, parts[0].GetImageMedia())
	assert.Equal(t, dataURL, parts[0].GetImageMedia().Url)
}

func TestClaudeToChatKeepsSingleStopSequenceAsArray(t *testing.T) {
	request := dto.ClaudeRequest{Model: "gpt-test", StopSequences: []string{"END"}}
	result, err := ClaudeMessagesRequestToOpenAIChat(context.Background(), request, nil)
	require.NoError(t, err)
	assert.Equal(t, []string{"END"}, result.Stop)
}

func TestClaudeSearchResultsToChat(t *testing.T) {
	const result = `{"type":"search_result","source":"urn:doc-42","title":"Reference","content":[{"type":"text","text":"Retrieved text"}]}`
	for _, tc := range []struct{ name, block, role string }{
		{"user", result, "user"},
		{"tool", `{"type":"tool_result","tool_use_id":"lookup","content":[` + result + `]}`, "tool"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var req dto.ClaudeRequest
			require.NoError(t, kitutil.UnmarshalJsonStr(`{"model":"test","messages":[{"role":"user","content":[`+tc.block+`]}]}`, &req))
			got, err := ClaudeMessagesRequestToOpenAIChat(context.Background(), req, nil)
			require.NoError(t, err)
			require.Len(t, got.Messages, 1)
			assert.Equal(t, tc.role, got.Messages[0].Role)
			parts := got.Messages[0].ParseContent()
			require.Len(t, parts, 1)
			const want = "Reference\nurn:doc-42\nRetrieved text"
			assert.Equal(t, want, parts[0].Text)
			meta := req.GetTokenCountMeta()
			assert.Contains(t, meta.CombineText, want)
			assert.Empty(t, meta.Files)
			response, err := ClaudeMessagesRequestToOpenAIResponses(context.Background(), req, nil)
			require.NoError(t, err)
			assert.Contains(t, string(response.Input), `Reference\nurn:doc-42\nRetrieved text`)
			content, err := req.Messages[0].ParseContent()
			require.NoError(t, err)
			require.Len(t, content, 1)
			assert.JSONEq(t, tc.block, content[0].GetJsonRowString())
		})
	}
}
