package xai

import "github.com/QuantumNous/new-api/relaykit/dto"

// ChatCompletionResponse represents the response from XAI chat completion API
type ChatCompletionResponse struct {
	Id                string                         `json:"id"`
	Object            string                         `json:"object"`
	Created           int64                          `json:"created"`
	Model             string                         `json:"model"`
	Choices           []dto.OpenAITextResponseChoice `json:"choices"`
	Usage             *dto.Usage                     `json:"usage"`
	SystemFingerprint string                         `json:"system_fingerprint"`
}

type ImageRequest struct {
	Model          string           `json:"model"`
	Prompt         string           `json:"prompt" binding:"required"`
	N              *uint            `json:"n,omitempty"`
	ResponseFormat string           `json:"response_format,omitempty"`
	AspectRatio    string           `json:"aspect_ratio,omitempty"`
	Resolution     string           `json:"resolution,omitempty"`
	Image          *imageReference  `json:"image,omitempty"`
	Images         []imageReference `json:"images,omitempty"`
}

type imageReference struct {
	Type string `json:"type"`
	URL  string `json:"url"`
}
