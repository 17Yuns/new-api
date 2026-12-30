package openai

import (
	"bytes"
	"io"
	"math"
	"net/http"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/logger"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
)

func OpenaiTTSHandler(c *gin.Context, resp *http.Response, info *relaycommon.RelayInfo) *dto.Usage {
	// the status code has been judged before, if there is a body reading failure,
	// it should be regarded as a non-recoverable error, so it should not return err for external retry.
	// Analogous to nginx's load balancing, it will only retry if it can't be requested or
	// if the upstream returns a specific status code, once the upstream has already written the header,
	// the subsequent failure of the response body should be regarded as a non-recoverable error,
	// and can be terminated directly.
	defer service.CloseResponseBodyGracefully(resp)
	usage := &dto.Usage{}
	usage.PromptTokens = info.GetEstimatePromptTokens()
	usage.TotalTokens = info.GetEstimatePromptTokens()
	for k, v := range resp.Header {
		if !service.ShouldCopyUpstreamHeader(c, k, v) {
			continue
		}
		c.Writer.Header().Set(k, v[0])
	}
	c.Writer.WriteHeader(resp.StatusCode)

	if info.IsStream || strings.HasPrefix(strings.ToLower(resp.Header.Get("Content-Type")), "text/event-stream") {
		helper.StreamScannerHandler(c, resp, info, func(data string, sr *helper.StreamResult) {
			if service.SundaySearch(data, "usage") {
				var simpleResponse dto.SimpleResponse
				if err := common.Unmarshal([]byte(data), &simpleResponse); err != nil {
					logger.LogError(c, err.Error())
					sr.Error(err)
				} else if simpleResponse.Usage.TotalTokens != 0 {
					usage.PromptTokens = simpleResponse.Usage.InputTokens
					usage.CompletionTokens = simpleResponse.OutputTokens
					usage.TotalTokens = simpleResponse.TotalTokens
				}
			}
			if err := helper.StringData(c, data); err != nil {
				sr.Error(err)
			}
		})
	} else {
		common.SetContextKey(c, constant.ContextKeyLocalCountTokens, true)
		audioFormat := "mp3"
		if audioReq, ok := info.Request.(*dto.AudioRequest); ok && audioReq.ResponseFormat != "" {
			audioFormat = audioReq.ResponseFormat
		}
		// PCM duration depends only on the byte count. Encoded formats need
		// a seekable copy for the existing duration decoder after delivery.
		var encoded bytes.Buffer
		var byteCount int64
		buf := make([]byte, 32<<10)
		for {
			n, readErr := resp.Body.Read(buf)
			if n > 0 {
				written, writeErr := c.Writer.Write(buf[:n])
				if written > 0 {
					byteCount += int64(written)
					if audioFormat != "pcm" {
						encoded.Write(buf[:written])
					}
					info.Generation.HasOutput = true
				}
				if writeErr == nil {
					writeErr = helper.FlushWriter(c)
				}
				if writeErr != nil {
					info.Generation.DownstreamStopped = true
					logger.LogError(c, common.LogText("failed to write TTS response: %v", writeErr))
					break
				}
			}
			if readErr != nil {
				if readErr != io.EOF {
					info.Generation.JSONUnfinished = true
					logger.LogError(c, common.LogText("failed to read TTS response body: %v", readErr))
				}
				break
			}
		}

		var duration float64
		var durationErr error

		if audioFormat == "pcm" {
			// PCM 格式没有文件头，根据 OpenAI TTS 的 PCM 参数计算时长
			// 采样率: 24000 Hz, 位深度: 16-bit (2 bytes), 声道数: 1
			const sampleRate = 24000
			const bytesPerSample = 2
			const channels = 1
			duration = float64(byteCount) / float64(sampleRate*bytesPerSample*channels)
		} else {
			ext := "." + audioFormat
			reader := bytes.NewReader(encoded.Bytes())
			duration, durationErr = common.GetAudioDuration(c.Request.Context(), reader, ext)
		}

		usage.PromptTokensDetails.TextTokens = usage.PromptTokens

		if durationErr != nil {
			logger.LogWarn(c, common.LogText("failed to get audio duration: %v", durationErr))
			// 如果无法获取时长，则设置保底的 CompletionTokens，根据body大小计算
			sizeInKB := float64(byteCount) / 1000.0
			estimatedTokens := common.QuotaRound(math.Ceil(sizeInKB)) // 粗略估算每KB约等于1 token
			usage.CompletionTokens = estimatedTokens
			usage.CompletionTokenDetails.AudioTokens = estimatedTokens
		} else if duration > 0 {
			// 计算 token: ceil(duration) / 60.0 * 1000，即每分钟 1000 tokens。
			// duration 解析自上游返回的音频元数据，饱和转换防止 int 回绕。
			completionTokens := common.QuotaRound(math.Ceil(duration) / 60.0 * 1000)
			usage.CompletionTokens = completionTokens
			usage.CompletionTokenDetails.AudioTokens = completionTokens
		}
		usage.TotalTokens = usage.PromptTokens + usage.CompletionTokens
	}

	return usage
}

func OpenaiSTTHandler(c *gin.Context, resp *http.Response, info *relaycommon.RelayInfo, responseFormat string) (*types.NewAPIError, *dto.Usage) {
	defer service.CloseResponseBodyGracefully(resp)

	if strings.HasPrefix(strings.ToLower(resp.Header.Get("Content-Type")), "text/event-stream") {
		info.IsStream = true
		for k, values := range resp.Header {
			if service.ShouldCopyUpstreamHeader(c, k, values) {
				c.Writer.Header().Set(k, values[0])
			}
		}
		c.Writer.Header().Del("Content-Length")
		helper.SetEventStreamHeaders(c)
		scanner := helper.NewStreamScanner(resp.Body)
		var reported *dto.Usage
		for scanner.Scan() {
			line := scanner.Text()
			if data, ok := strings.CutPrefix(line, "data:"); ok {
				var frame struct {
					Usage *dto.Usage `json:"usage"`
					Delta string     `json:"delta"`
					Text  string     `json:"text"`
				}
				if common.UnmarshalJsonStr(data, &frame) == nil {
					if frame.Usage != nil {
						reported = dto.MergeUsageNonZero(reported, frame.Usage)
					}
					if frame.Delta != "" || frame.Text != "" {
						info.Generation.HasOutput = true
					}
				}
			}
			if _, err := c.Writer.WriteString(line + "\n"); err != nil {
				info.Generation.DownstreamStopped = true
				break
			}
			if line == "" {
				if err := helper.FlushWriter(c); err != nil {
					info.Generation.DownstreamStopped = true
					break
				}
			}
		}
		if err := scanner.Err(); err != nil {
			if !c.Writer.Written() {
				return types.NewOpenAIError(err, types.ErrorCodeReadResponseBodyFailed, http.StatusBadGateway), nil
			}
			info.Generation.JSONUnfinished = true
			logger.LogError(c, common.LogText("error_scanning_stream_response: %s", err.Error()))
		}
		if reported != nil && (reported.TotalTokens > 0 || reported.InputTokens > 0 || reported.OutputTokens > 0 || service.ValidUsage(reported)) {
			if reported.PromptTokens == 0 {
				reported.PromptTokens = reported.InputTokens
			}
			if reported.CompletionTokens == 0 {
				reported.CompletionTokens = reported.OutputTokens
			}
			if reported.TotalTokens == 0 {
				reported.TotalTokens = reported.PromptTokens + reported.CompletionTokens
			}
			return nil, reported
		}
		return nil, &dto.Usage{PromptTokens: info.GetEstimatePromptTokens(), TotalTokens: info.GetEstimatePromptTokens()}
	}
	responseBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return types.NewOpenAIError(err, types.ErrorCodeReadResponseBodyFailed, http.StatusInternalServerError), nil
	}
	// 写入新的 response body
	service.IOCopyBytesGracefully(c, resp, responseBody)

	var responseData struct {
		Usage *dto.Usage `json:"usage"`
	}
	if err := common.Unmarshal(responseBody, &responseData); err == nil && responseData.Usage != nil {
		if responseData.Usage.TotalTokens > 0 {
			usage := responseData.Usage
			if usage.PromptTokens == 0 {
				usage.PromptTokens = usage.InputTokens
			}
			if usage.CompletionTokens == 0 {
				usage.CompletionTokens = usage.OutputTokens
			}
			return nil, usage
		}
	}

	usage := &dto.Usage{}
	usage.PromptTokens = info.GetEstimatePromptTokens()
	usage.CompletionTokens = 0
	usage.TotalTokens = usage.PromptTokens + usage.CompletionTokens
	return nil, usage
}
