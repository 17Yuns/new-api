package constant

import "strings"

type TaskPlatform string

const (
	TaskPlatformSuno       TaskPlatform = "suno"
	TaskPlatformMidjourney              = "mj"
)

const (
	TaskMediaTypeImage = "image"
	TaskMediaTypeVideo = "video"
	TaskMediaTypeAudio = "audio"
	TaskMediaTypeOther = "other"
)

const (
	TaskActionImageToVideo       = "image_to_video"
	TaskActionTextToVideo        = "text_to_video"
	TaskActionFirstTailToVideo   = "first_tail_to_video"
	TaskActionReferenceToVideo   = "reference_to_video"
	TaskActionRemix              = "remix"
	TaskActionImageGeneration    = "image_generation"
	TaskActionImageEdit          = "image_edit"
	TaskActionAudioSpeech        = "audio_speech"
	TaskActionAudioTranscription = "audio_transcription"
	TaskActionAudioTranslation   = "audio_translation"
)

var legacyTaskActionAliases = map[string]string{
	"generate":          TaskActionImageToVideo,
	"textGenerate":      TaskActionTextToVideo,
	"firstTailGenerate": TaskActionFirstTailToVideo,
	"referenceGenerate": TaskActionReferenceToVideo,
	"remixGenerate":     TaskActionRemix,
}

// TaskPluginEnabled is the master switch for the whole task-plugin system.
// When disabled, factory and override plugins both stop serving.
var TaskPluginEnabled = true

// NormalizeTaskAction maps persisted legacy action names to the canonical task
// action vocabulary. Unknown platform-specific actions pass through unchanged.
func NormalizeTaskAction(action string) string {
	if canonical, ok := legacyTaskActionAliases[action]; ok {
		return canonical
	}
	return action
}

// ValidTaskMediaType reports whether mediaType is empty or a supported task
// media filter value.
func ValidTaskMediaType(mediaType string) bool {
	switch mediaType {
	case "", TaskMediaTypeImage, TaskMediaTypeVideo, TaskMediaTypeAudio, TaskMediaTypeOther:
		return true
	default:
		return false
	}
}

// ClassifyTaskMediaType infers the canonical media category for a task from
// its normalized action, request path, and platform.
func ClassifyTaskMediaType(platform TaskPlatform, action string, requestPath string) string {
	normalizedAction := strings.ToLower(strings.TrimSpace(NormalizeTaskAction(action)))
	normalizedPlatform := strings.ToLower(strings.TrimSpace(string(platform)))
	normalizedPath := strings.ToLower(strings.TrimSpace(requestPath))

	switch normalizedAction {
	case TaskActionAudioSpeech, TaskActionAudioTranscription, TaskActionAudioTranslation,
		"music", "lyrics", "tts", "stt", "speech", "transcription", "translation":
		return TaskMediaTypeAudio
	case TaskActionImageToVideo, TaskActionTextToVideo, TaskActionFirstTailToVideo,
		TaskActionReferenceToVideo, TaskActionRemix,
		"video", "video_generation", "text2video", "img2video", "image2video":
		return TaskMediaTypeVideo
	case TaskActionImageGeneration, TaskActionImageEdit,
		"imagine", "upscale", "variation", "high_variation", "low_variation",
		"pan", "describe", "blend", "shorten", "reroll", "inpaint",
		"swap_face", "zoom", "custom_zoom", "edits", "text2image", "img2img", "image2image":
		return TaskMediaTypeImage
	}

	if strings.Contains(normalizedAction, "audio") ||
		strings.Contains(normalizedAction, "music") ||
		strings.Contains(normalizedAction, "speech") ||
		strings.Contains(normalizedPath, "/audio/") {
		return TaskMediaTypeAudio
	}
	if strings.Contains(normalizedAction, "video") || strings.Contains(normalizedPath, "/videos") {
		return TaskMediaTypeVideo
	}
	if strings.Contains(normalizedAction, "image") ||
		strings.Contains(normalizedAction, "draw") ||
		strings.Contains(normalizedPath, "/images/") {
		return TaskMediaTypeImage
	}

	switch normalizedPlatform {
	case "suno", "sunoapi":
		return TaskMediaTypeAudio
	case "kling", "veo", "runway", "luma", "viggle", "sora", "vidu", "hailuo", "wan", "minimax_video", "doubao_video", "jimeng_video":
		return TaskMediaTypeVideo
	case "mj", "midjourney", "openai_image", "flux", "ideogram", "recraft", "jimeng", "seedream", "imagen":
		return TaskMediaTypeImage
	}

	return TaskMediaTypeOther
}
