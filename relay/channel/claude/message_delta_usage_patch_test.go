package claude

import (
	"testing"

	"github.com/MoeForge/moego/ojson"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/setting/model_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestPatchClaudeMessageDeltaUsageDataPreserveUnknownFields(t *testing.T) {
	originalData := `{"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":53},"vendor_meta":{"trace_id":"trace_001"}}`
	usage := &dto.ClaudeUsage{
		InputTokens:              100,
		CacheReadInputTokens:     30,
		CacheCreationInputTokens: 50,
	}

	patchedData := patchClaudeMessageDeltaUsageData(originalData, usage)

	require.Equal(t, "message_delta", ojson.Get(patchedData, "type").String())
	require.Equal(t, "end_turn", ojson.Get(patchedData, "delta.stop_reason").String())
	require.Equal(t, "trace_001", ojson.Get(patchedData, "vendor_meta.trace_id").String())
	require.EqualValues(t, 53, ojson.Get(patchedData, "usage.output_tokens").Int())
	require.EqualValues(t, 100, ojson.Get(patchedData, "usage.input_tokens").Int())
	require.EqualValues(t, 30, ojson.Get(patchedData, "usage.cache_read_input_tokens").Int())
	require.EqualValues(t, 50, ojson.Get(patchedData, "usage.cache_creation_input_tokens").Int())
}

func TestPatchClaudeMessageDeltaUsageDataZeroValueChecks(t *testing.T) {
	originalData := `{"type":"message_delta","usage":{"output_tokens":53,"input_tokens":9,"cache_read_input_tokens":0}}`
	usage := &dto.ClaudeUsage{
		InputTokens:              100,
		CacheReadInputTokens:     30,
		CacheCreationInputTokens: 0,
	}

	patchedData := patchClaudeMessageDeltaUsageData(originalData, usage)

	require.EqualValues(t, 9, ojson.Get(patchedData, "usage.input_tokens").Int())
	require.EqualValues(t, 30, ojson.Get(patchedData, "usage.cache_read_input_tokens").Int())
	assert.False(t, ojson.Get(patchedData, "usage.cache_creation_input_tokens").Exists())
}

func TestShouldSkipClaudeMessageDeltaUsagePatch(t *testing.T) {
	originGlobalPassThrough := model_setting.GetGlobalSettings().PassThroughRequestEnabled
	t.Cleanup(func() {
		model_setting.GetGlobalSettings().PassThroughRequestEnabled = originGlobalPassThrough
	})

	model_setting.GetGlobalSettings().PassThroughRequestEnabled = true
	assert.True(t, shouldSkipClaudeMessageDeltaUsagePatch(&relaycommon.RelayInfo{}))

	model_setting.GetGlobalSettings().PassThroughRequestEnabled = false
	assert.True(t, shouldSkipClaudeMessageDeltaUsagePatch(&relaycommon.RelayInfo{
		ChannelMeta: &relaycommon.ChannelMeta{ChannelSetting: dto.ChannelSettings{PassThroughBodyEnabled: true}},
	}))
	assert.False(t, shouldSkipClaudeMessageDeltaUsagePatch(&relaycommon.RelayInfo{
		ChannelMeta: &relaycommon.ChannelMeta{ChannelSetting: dto.ChannelSettings{PassThroughBodyEnabled: false}},
	}))
}

func TestBuildMessageDeltaPatchUsage(t *testing.T) {
	t.Run("merge missing fields from claudeInfo", func(t *testing.T) {
		claudeResponse := &dto.ClaudeResponse{Usage: &dto.ClaudeUsage{OutputTokens: 53}}
		claudeInfo := &ClaudeResponseInfo{
			Usage: &dto.Usage{
				PromptTokens: 100,
				PromptTokensDetails: dto.InputTokenDetails{
					CachedTokens:         30,
					CachedCreationTokens: 50,
				},
				ClaudeCacheCreation5mTokens: 10,
				ClaudeCacheCreation1hTokens: 20,
			},
		}

		usage := buildMessageDeltaPatchUsage(claudeResponse, claudeInfo)
		require.NotNil(t, usage)
		require.EqualValues(t, 100, usage.InputTokens)
		require.EqualValues(t, 30, usage.CacheReadInputTokens)
		require.EqualValues(t, 50, usage.CacheCreationInputTokens)
		require.EqualValues(t, 53, usage.OutputTokens)
		require.NotNil(t, usage.CacheCreation)
		require.EqualValues(t, 30, usage.CacheCreation.Ephemeral5mInputTokens)
		require.EqualValues(t, 20, usage.CacheCreation.Ephemeral1hInputTokens)
	})

	t.Run("keep upstream non-zero values", func(t *testing.T) {
		claudeResponse := &dto.ClaudeResponse{Usage: &dto.ClaudeUsage{
			InputTokens:              9,
			CacheReadInputTokens:     7,
			CacheCreationInputTokens: 6,
		}}
		claudeInfo := &ClaudeResponseInfo{Usage: &dto.Usage{
			PromptTokens: 100,
			PromptTokensDetails: dto.InputTokenDetails{
				CachedTokens:         30,
				CachedCreationTokens: 50,
			},
		}}

		usage := buildMessageDeltaPatchUsage(claudeResponse, claudeInfo)
		require.EqualValues(t, 9, usage.InputTokens)
		require.EqualValues(t, 7, usage.CacheReadInputTokens)
		require.EqualValues(t, 6, usage.CacheCreationInputTokens)
	})

	t.Run("leave the cache lifetime unspecified when only the total is known", func(t *testing.T) {
		claudeResponse := &dto.ClaudeResponse{Usage: &dto.ClaudeUsage{
			OutputTokens:             53,
			CacheCreationInputTokens: 50,
		}}
		claudeInfo := &ClaudeResponseInfo{Usage: &dto.Usage{
			PromptTokensDetails: dto.InputTokenDetails{
				CachedCreationTokens: 50,
			},
		}}

		usage := buildMessageDeltaPatchUsage(claudeResponse, claudeInfo)
		require.NotNil(t, usage)
		assert.Equal(t, 50, usage.CacheCreationInputTokens)
		assert.Nil(t, usage.CacheCreation)
	})
}

func TestClaudeCumulativeCacheWriteBreakdown(t *testing.T) {
	for _, tc := range []struct {
		name                string
		split               *dto.ClaudeCacheCreationUsage
		wantShort, wantLong int
	}{
		{"replace both buckets", &dto.ClaudeCacheCreationUsage{Ephemeral5mInputTokens: 17383}, 17383, 0},
		{"preserve when absent", nil, 8691, 8692},
		{"replace with long only", &dto.ClaudeCacheCreationUsage{Ephemeral1hInputTokens: 17383}, 0, 17383},
	} {
		t.Run(tc.name, func(t *testing.T) {
			info := &ClaudeResponseInfo{Usage: &dto.Usage{PromptTokensDetails: dto.InputTokenDetails{CachedCreationTokens: 17383}, ClaudeCacheCreation5mTokens: 8691, ClaudeCacheCreation1hTokens: 8692}}
			delta := &dto.ClaudeResponse{Type: "message_delta", Usage: &dto.ClaudeUsage{OutputTokens: 9, CacheCreationInputTokens: 17383, CacheCreation: tc.split}}
			FormatClaudeResponseInfo(delta, nil, info)
			require.NotNil(t, info.Usage.BillingUsage)
			canonical, ok := info.Usage.BillingUsage.CanonicalUsage()
			require.True(t, ok)
			for _, usage := range []*dto.Usage{info.Usage, canonical} {
				assert.Equal(t, tc.wantShort, usage.ClaudeCacheCreation5mTokens)
				assert.Equal(t, tc.wantLong, usage.ClaudeCacheCreation1hTokens)
			}
		})
	}
}
