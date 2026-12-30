package openai

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// An upstream withholds its second segment until the first has reached the
// client. This exercises flush behavior without timing assumptions.
type segmentedAudioReader struct {
	t     *testing.T
	rec   *httptest.ResponseRecorder
	parts [][]byte
	index int
}

func (r *segmentedAudioReader) Read(p []byte) (int, error) {
	if r.index == len(r.parts) {
		return 0, io.EOF
	}
	if r.index == 1 {
		require.True(r.t, r.rec.Flushed)
		require.Equal(r.t, r.parts[0], r.rec.Body.Bytes())
	}
	part := r.parts[r.index]
	require.LessOrEqual(r.t, len(part), len(p))
	r.index++
	return copy(p, part), nil
}

func TestAudioDeliveryBeforeUpstreamEOF(t *testing.T) {
	for _, speech := range []bool{true, false} {
		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Request = httptest.NewRequest(http.MethodPost, "/", nil)
		info := &relaycommon.RelayInfo{Request: &dto.AudioRequest{StreamFormat: "audio", ResponseFormat: "pcm"}}
		info.SetEstimatePromptTokens(10)
		reader := &segmentedAudioReader{t: t, rec: rec}
		resp := &http.Response{StatusCode: 200, Header: http.Header{}, Body: io.NopCloser(reader)}
		var usage *dto.Usage
		if speech {
			resp.Header.Set("Content-Type", "audio/pcm")
			reader.parts = [][]byte{bytes.Repeat([]byte{1}, 24000), bytes.Repeat([]byte{2}, 24000)}
			usage = OpenaiTTSHandler(c, resp, info)
			assert.Equal(t, 17, usage.CompletionTokenDetails.AudioTokens)
			assert.Equal(t, 27, usage.TotalTokens)
		} else {
			resp.Header.Set("Content-Type", "text/event-stream; charset=utf-8")
			reader.parts = [][]byte{[]byte("event: transcript.text.delta\ndata: {\"delta\":\"hi\"}\n\n"), []byte("data: {\"text\":\"hi\",\"usage\":{\"input_tokens\":14,\"output_tokens\":3,\"total_tokens\":17}}\n\ndata: [DONE]\n\n")}
			err, u := OpenaiSTTHandler(c, resp, info, "json")
			require.Nil(t, err)
			usage = u
			assert.Equal(t, 14, usage.PromptTokens)
			assert.Equal(t, 3, usage.CompletionTokens)
		}
		assert.Equal(t, bytes.Join(reader.parts, nil), rec.Body.Bytes())
	}
}
