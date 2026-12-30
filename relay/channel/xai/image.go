package xai

import (
	"bufio"
	"encoding/base64"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"strings"

	"github.com/QuantumNous/new-api/common"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relay/constant"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/gin-gonic/gin"
)

func (a *Adaptor) ConvertImageRequest(c *gin.Context, info *relaycommon.RelayInfo, request dto.ImageRequest) (any, error) {
	a.convertedImageEdit = false
	body := ImageRequest{Model: request.Model, Prompt: request.Prompt, N: request.N, ResponseFormat: request.ResponseFormat}
	// ImageRequest.MarshalJSON deliberately drops extras. Only read the two
	// supported options from the original request, never forward arbitrary keys.
	extra := request.Extra
	if original, ok := info.Request.(*dto.ImageRequest); ok && original != nil {
		extra = original.Extra
	}
	for name, target := range map[string]*string{"aspect_ratio": &body.AspectRatio, "resolution": &body.Resolution} {
		if raw := extra[name]; len(raw) > 0 && common.Unmarshal(raw, target) != nil {
			return nil, types.NewErrorWithStatusCode(errors.New(name+" must be a string"), types.ErrorCodeInvalidRequest, http.StatusBadRequest, types.ErrOptionWithSkipRetry())
		}
	}
	if info.RelayMode != constant.RelayModeImagesEdits {
		return body, nil
	}
	images, err := body.editImages(c.Request, request)
	if err != nil {
		return nil, types.NewErrorWithStatusCode(err, types.ErrorCodeInvalidRequest, http.StatusBadRequest, types.ErrOptionWithSkipRetry())
	}
	if len(images) == 1 {
		body.Image = &images[0]
	} else {
		body.Images = images
	}
	a.convertedImageEdit = true
	return body, nil
}

func (body *ImageRequest) editImages(req *http.Request, request dto.ImageRequest) ([]imageReference, error) {
	const maxSources = 5
	var refs []imageReference
	var sources []any
	form := req.MultipartForm
	if len(request.Mask) > 0 && string(request.Mask) != "null" || form != nil && (len(form.File["mask"]) > 0 || req.PostForm.Get("mask") != "") {
		return nil, errors.New("xAI image edits do not support masks")
	}
	if form != nil {
		body.ResponseFormat = req.PostForm.Get("response_format")
		body.AspectRatio = req.PostForm.Get("aspect_ratio")
		body.Resolution = req.PostForm.Get("resolution")
		for _, key := range []string{"image", "image[]", "images"} {
			if len(form.File[key])+len(form.Value[key])+len(sources)+len(refs) > maxSources {
				return nil, errors.New("xAI image edits accept at most five images")
			}
			for _, file := range form.File[key] {
				data, err := imageDataURL(file)
				if err != nil {
					return nil, err
				}
				refs = append(refs, imageReference{Type: "image_url", URL: data})
			}
			for _, value := range form.Value[key] {
				sources = append(sources, value)
			}
		}
	} else {
		for _, raw := range []common.RawMessage{request.Image, request.Images} {
			if len(raw) == 0 || string(raw) == "null" {
				continue
			}
			var input any
			if err := common.Unmarshal(raw, &input); err != nil {
				return nil, errors.New("invalid xAI image input")
			}
			if items, ok := input.([]any); ok {
				sources = append(sources, items...)
			} else {
				sources = append(sources, input)
			}
		}
	}
	if len(sources)+len(refs) < 1 || len(sources)+len(refs) > maxSources {
		return nil, errors.New("xAI image edits require one to five images")
	}
	for _, source := range sources {
		value, _ := source.(string)
		if obj, ok := source.(map[string]any); ok {
			value, _ = obj["url"].(string)
			if value == "" {
				value, _ = obj["image_url"].(string)
			}
			if nested, ok := obj["image_url"].(map[string]any); ok {
				value, _ = nested["url"].(string)
			}
		}
		value = strings.TrimSpace(value)
		if strings.HasPrefix(value, "data:image/") {
			h, data, ok := strings.Cut(value, ",")
			if !ok || !strings.HasSuffix(h, ";base64") || data == "" {
				return nil, errors.New("invalid image data URL")
			}
		} else if u, err := url.Parse(value); err != nil || u.Hostname() == "" || u.Scheme != "https" && u.Scheme != "http" {
			return nil, errors.New("xAI image edits require a URL or base64 image data URL")
		}
		refs = append(refs, imageReference{Type: "image_url", URL: value})
	}
	return refs, nil
}

func imageDataURL(header *multipart.FileHeader) (string, error) {
	f, err := header.Open()
	if err != nil {
		return "", errors.New("failed to open image")
	}
	defer f.Close()
	r := bufio.NewReader(f)
	start, err := r.Peek(512)
	if err != nil && err != io.EOF {
		return "", errors.New("failed to read image")
	}
	mime := http.DetectContentType(start)
	switch mime {
	case "image/jpeg", "image/png", "image/webp":
	default:
		return "", errors.New("expected a JPEG, PNG or WebP image")
	}
	var result strings.Builder
	result.WriteString("data:" + mime + ";base64,")
	enc := base64.NewEncoder(base64.StdEncoding, &result)
	if _, err := io.Copy(enc, r); err != nil {
		return "", errors.New("failed to read image")
	}
	if err := enc.Close(); err != nil {
		return "", err
	}
	return result.String(), nil
}
