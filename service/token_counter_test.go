package service

import (
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestKnownMediaDoesNotFetchForFixedTokenEstimate(t *testing.T) {
	old := constant.GetMediaToken
	constant.GetMediaToken = true
	t.Cleanup(func() { constant.GetMediaToken = old })
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest("POST", "/v1/chat/completions", nil)
	common.SetContextKey(c, constant.ContextKeyOriginalModel, "qwen-vl")
	file := &types.FileMeta{FileType: types.FileTypeImage, Source: types.NewFileSourceFromData("https://example.invalid/image.png", "image/png")}
	info := &relaycommon.RelayInfo{IsStream: true, RelayFormat: types.RelayFormatOpenAI}
	meta := &types.TokenCountMeta{Files: []*types.FileMeta{file}}
	total, err := CountRequestToken(c, meta, info)
	require.NoError(t, err)
	assert.Greater(t, total, 3)
	info.IsStream = false
	nonStream, err := CountRequestToken(c, meta, info)
	require.NoError(t, err)
	assert.Equal(t, total, nonStream)
}
