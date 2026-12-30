package vertex

import (
	"encoding/base64"
	"encoding/binary"
	"errors"
	"math"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
)

// Vertex predict returns one vector per instance. Gemini Embedding 2
// uses embedContent with one vector and a separate usageMetadata object.
func vertexEmbeddingResponse(c *gin.Context, resp *http.Response, info *relaycommon.RelayInfo) (*dto.Usage, *types.NewAPIError) {
	defer service.CloseResponseBodyGracefully(resp)
	type vector struct {
		Values     []float64 `json:"values"`
		Statistics struct {
			TokenCount float64 `json:"token_count"`
		} `json:"statistics"`
	}
	var response struct {
		Predictions []struct {
			Embedding vector `json:"embeddings"`
		} `json:"predictions"`
		Embedding *vector                 `json:"embedding"`
		Usage     dto.GeminiUsageMetadata `json:"usageMetadata"`
	}
	if err := common.DecodeJson(resp.Body, &response); err != nil {
		return nil, types.NewOpenAIError(err, types.ErrorCodeBadResponseBody, http.StatusBadGateway)
	}
	var vectors []vector
	if response.Embedding != nil {
		vectors = append(vectors, *response.Embedding)
	} else {
		for _, p := range response.Predictions {
			vectors = append(vectors, p.Embedding)
		}
	}
	request, _ := info.Request.(*dto.EmbeddingRequest)
	if len(vectors) == 0 || request != nil && len(vectors) != len(request.ParseInput()) {
		return nil, types.NewOpenAIError(errors.New("incomplete Vertex embedding result"), types.ErrorCodeBadResponseBody, http.StatusBadGateway)
	}
	data := make([]map[string]any, 0, len(vectors))
	var tokens float64
	for i, embedding := range vectors {
		if len(embedding.Values) == 0 || embedding.Statistics.TokenCount < 0 {
			return nil, types.NewOpenAIError(errors.New("invalid Vertex embedding"), types.ErrorCodeBadResponseBody, http.StatusBadGateway)
		}
		tokens += embedding.Statistics.TokenCount
		var value any = embedding.Values
		if request != nil && request.EncodingFormat == "base64" {
			raw := make([]byte, 0, len(embedding.Values)*4)
			for _, v := range embedding.Values {
				raw = binary.LittleEndian.AppendUint32(raw, math.Float32bits(float32(v)))
			}
			value = base64.StdEncoding.EncodeToString(raw)
		}
		data = append(data, map[string]any{"object": "embedding", "index": i, "embedding": value})
	}
	input := common.QuotaRound(tokens)
	if input == 0 {
		input = max(response.Usage.InputTokens(), response.Usage.TotalTokenCount)
	}
	if input == 0 {
		input = info.GetEstimatePromptTokens()
	}
	usage := &dto.Usage{PromptTokens: input, TotalTokens: input}
	c.JSON(http.StatusOK, gin.H{"object": "list", "data": data, "model": info.UpstreamModelName, "usage": usage})
	return usage, nil
}
