package service

import (
	"net/url"
	"strings"

	"github.com/MoeForge/moego/ojson"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
)

func TaskHasPluginExecution(task *model.Task) bool {
	return task != nil &&
		task.PrivateData.Execution != nil &&
		task.PrivateData.Execution.TaskPlugin != nil &&
		strings.TrimSpace(task.PrivateData.Execution.TaskPlugin.Key) != ""
}

// Old task rows predate plugin execution snapshots. Some contain only the
// provider's video link in Data, with a gateway proxy loop in ResultURL.
func LegacyVideoURL(task *model.Task) string {
	if task == nil || task.Status != model.TaskStatusSuccess || !task.ResultRetrievable() ||
		TaskHasPluginExecution(task) || task.Platform == constant.TaskPlatformSuno {
		return ""
	}
	media := constant.ClassifyTaskMediaType(task.Platform, task.Action, "")
	if media == constant.TaskMediaTypeAudio || media == constant.TaskMediaTypeImage && task.Action != "" {
		return ""
	}
	if media == constant.TaskMediaTypeVideo {
		if link := strings.TrimSpace(task.GetResultURL()); link != "" && !IsTaskMediaFallbackLoop(link, task.TaskID) {
			return link
		}
	}
	// Only explicit video fields can identify a task with a missing action.
	for _, path := range []string{"video_url", "content.video_url", "data.video_url", "metadata.video_url", "output.video_url"} {
		link := strings.TrimSpace(ojson.GetBytes(task.Data, path).String())
		if (strings.HasPrefix(link, "https://") || strings.HasPrefix(link, "http://")) && !IsTaskMediaFallbackLoop(link, task.TaskID) {
			return link
		}
	}
	return ""
}

func IsTaskMediaFallbackLoop(rawURL, taskID string) bool {
	parsedURL, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || parsedURL == nil {
		return false
	}
	path, err := url.PathUnescape(parsedURL.EscapedPath())
	if err != nil {
		path = parsedURL.Path
	}
	if path == "/v1/videos/"+taskID+"/content" {
		return true
	}
	artifactPrefix := "/v1/tasks/" + taskID + "/artifacts/"
	return strings.HasPrefix(path, artifactPrefix) && strings.HasSuffix(path, "/content")
}

// TaskVideoFallbackURL resolves the same direct result both for video
// projection and for the content proxy when a plugin supplies no descriptor.
func TaskVideoFallbackURL(task *model.Task) string {
	if task == nil || task.Status != model.TaskStatusSuccess || !task.ResultRetrievable() {
		return ""
	}
	if link := strings.TrimSpace(task.GetResultURL()); link != "" && !IsTaskMediaFallbackLoop(link, task.TaskID) {
		return link
	}
	return LegacyVideoURL(task)
}
