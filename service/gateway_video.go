package service

import (
	"bufio"
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/MoeForge/moego/ojson"
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	perfmetrics "github.com/QuantumNous/new-api/pkg/perf_metrics"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// InlineVideo holds the submission response only until it is written to the
// caller or decoded into a private object. Nothing here is a task snapshot.
type InlineVideo struct {
	Body        []byte
	ContentType string
	artifact    *model.VideoArtifact
}

type GatewayVideoJob struct {
	observation *relayObservation
	req         *http.Request
	client      http.Client
	config      dto.VideoDeliverySettings
	Deadline    int64
	Close       func()
	start       sync.Once
}

var (
	videoWorkers                   sync.WaitGroup
	videoContext, stopVideoWorkers = context.WithCancel(context.Background())
	videoObject                    = regexp.MustCompile(`^video-([0-9]+)-[0-9a-f-]{36}\.bin$`)
	errGenerateVideo               = errors.New("Video generation failed")
	errVideoSize                   = errors.New("Video response exceeds the channel limit")
	errVideoContent                = errors.New("Invalid video response")
	errVideoStorage                = errors.New("Video storage unavailable")
)

func videoDirectory() string {
	if path := os.Getenv("TASK_VIDEO_STORAGE_DIR"); path != "" {
		return path
	}
	return filepath.Join("data", "task-videos")
}

func NewGatewayVideoJob(c *gin.Context, info *relaycommon.RelayInfo, req *http.Request) (*GatewayVideoJob, *types.NewAPIError) {
	settings := info.ChannelSetting
	config := *settings.VideoDelivery
	client, err := GetHttpClientWithProxySettings(settings.Proxy, settings)
	if err != nil {
		return nil, types.NewError(errGenerateVideo, types.ErrorCodeDoRequestFailed, types.ErrOptionWithSkipRetry())
	}
	parent := c.Request.Context()
	if config.Mode == "gateway" {
		if err := os.MkdirAll(videoDirectory(), 0700); err != nil {
			return nil, types.NewError(errVideoStorage, types.ErrorCodeDoRequestFailed, types.ErrOptionWithSkipRetry())
		}
		parent = videoContext
	}
	deadline := time.Now().Add(time.Duration(config.TimeoutSeconds) * time.Second)
	ctx, cancel := context.WithDeadline(parent, deadline)
	// A gateway lease is renewed until the upstream finishes. The caller's
	// Gin context and request body may already have been recycled by then.
	scope := c.Copy()
	scope.Request = req.WithContext(ctx)
	release, capacityErr := AcquireRelayCapacity(scope, info)
	if capacityErr != nil {
		cancel()
		return nil, capacityErr
	}
	job := &GatewayVideoJob{
		observation: observation(scope), req: scope.Request, client: *client, config: config,
		Deadline: deadline.Add(time.Second).Unix(),
		Close:    sync.OnceFunc(func() { defer cancel(); release() }),
	}
	job.client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return job, nil
}

// Generate accepts raw MP4/WebM or the vLLM-Omni single-video JSON envelope.
// A non-success response, a corrupt payload or an oversized reply is never
// forwarded to the plugin, logged or interpreted as a task identifier.
func (j *GatewayVideoJob) Generate() (generated *InlineVideo, resultErr error) {
	if o := j.observation; o != nil {
		o.observeTarget(j.req.URL, 0)
		defer func() {
			o.mu.Lock()
			defer o.mu.Unlock()
			if generated != nil && resultErr == nil {
				o.attemptOutcome = "success"
			}
		}()
	}
	resp, err := j.client.Do(j.req)
	if j.observation != nil && resp != nil {
		j.observation.observeTarget(j.req.URL, resp.StatusCode)
	}
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			return nil, context.DeadlineExceeded
		}
		return nil, errGenerateVideo
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 || resp.StatusCode == http.StatusPartialContent {
		return nil, errGenerateVideo
	}
	maxBytes := int64(j.config.MaxResponseMB) << 20
	if resp.ContentLength > maxBytes {
		return nil, errVideoSize
	}
	// Raw gateway videos go straight to the private file. JSON must still
	// be validated as one bounded response before decoding its single item.
	reader := bufio.NewReader(io.LimitReader(resp.Body, maxBytes+1))
	head, peekErr := reader.Peek(512)
	if peekErr != nil && !errors.Is(peekErr, io.EOF) {
		if j.req.Context().Err() != nil {
			return nil, j.req.Context().Err()
		}
		return nil, errGenerateVideo
	}
	mime := http.DetectContentType(head)
	rawVideo := mime == "video/mp4" || mime == "video/webm"
	if !rawVideo && len(bytes.TrimSpace(head)) != 0 && !bytes.HasPrefix(bytes.TrimSpace(head), []byte("{")) {
		return nil, errVideoContent
	}
	if j.config.Mode == "gateway" && rawVideo {
		artifact, err := j.store(reader, mime, maxBytes)
		if err != nil {
			return nil, err
		}
		return &InlineVideo{artifact: artifact}, nil
	}
	raw, err := io.ReadAll(reader)
	if err != nil {
		if j.req.Context().Err() != nil {
			return nil, j.req.Context().Err()
		}
		return nil, errGenerateVideo
	}
	if int64(len(raw)) > maxBytes {
		return nil, errVideoSize
	}
	output := &InlineVideo{Body: raw}
	var media io.Reader = bytes.NewReader(raw)
	if bytes.HasPrefix(bytes.TrimSpace(raw), []byte("{")) {
		if !ojson.ValidBytes(raw) || ojson.GetBytesNoCopy(raw, "data.#").Int() != 1 ||
			ojson.GetBytesNoCopy(raw, "error").String() != "" {
			return nil, errVideoContent
		}
		encoded := ojson.GetBytesNoCopy(raw, "data.0.b64_json")
		if encoded.Type != ojson.String || encoded.Str == "" {
			return nil, errVideoContent
		}
		media = base64.NewDecoder(base64.StdEncoding.Strict(), strings.NewReader(encoded.Str))
		output.ContentType = "application/json"
	}
	buf := bufio.NewReader(media)
	head, _ = buf.Peek(512)
	mime = http.DetectContentType(head)
	if mime != "video/mp4" && mime != "video/webm" {
		return nil, errVideoContent
	}
	if j.config.Mode == "gateway" {
		artifact, err := j.store(buf, mime, maxBytes)
		if err != nil {
			return nil, err
		}
		return &InlineVideo{artifact: artifact}, nil
	}
	if output.ContentType == "" {
		output.ContentType = mime
	}
	if _, err := io.Copy(io.Discard, buf); err != nil {
		return nil, errVideoContent
	}
	if err := j.req.Context().Err(); err != nil {
		return nil, err
	}
	return output, nil
}

func (j *GatewayVideoJob) store(media io.Reader, mime string, maxBytes int64) (*model.VideoArtifact, error) {
	// A crash during the write leaves a file the normal sweep can reclaim.
	object := fmt.Sprintf("video-%d-%s.bin", j.Deadline, uuid.NewString())
	root, err := os.OpenRoot(videoDirectory())
	if err != nil {
		return nil, errVideoStorage
	}
	defer root.Close()
	file, err := root.OpenFile(object, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0600)
	if err != nil {
		return nil, errVideoStorage
	}
	size, copyErr := io.Copy(file, media)
	closeErr := file.Close()
	if copyErr != nil || closeErr != nil || size > maxBytes || j.req.Context().Err() != nil {
		_ = root.Remove(object)
		if err := j.req.Context().Err(); err != nil {
			return nil, err
		}
		if size > maxBytes {
			return nil, errVideoSize
		}
		if errors.As(copyErr, new(base64.CorruptInputError)) || errors.Is(copyErr, io.ErrUnexpectedEOF) {
			return nil, errVideoContent
		}
		return nil, errVideoStorage
	}
	expires := time.Now().Add(time.Duration(j.config.RetentionMinutes) * time.Minute).Unix()
	finalName := fmt.Sprintf("video-%d-%s.bin", expires, uuid.NewString())
	if err := root.Rename(object, finalName); err != nil {
		_ = root.Remove(object)
		return nil, errVideoStorage
	}
	return &model.VideoArtifact{Object: finalName, MIME: mime, ExpiresAt: expires}, nil
}

// Start transfers ownership of the slot and signed request after the normal
// task insert, settlement, consumption log and acknowledgement.
func (j *GatewayVideoJob) Start(task model.Task) {
	j.start.Do(func() {
		videoWorkers.Go(func() {
			defer j.Close()
			defer func() {
				if recover() != nil {
					common.SysError(common.LogText("video worker failed for task %s", task.TaskID))
					finishGatewayVideo(&task, nil, errGenerateVideo)
				}
			}()
			claimed, err := task.ClaimGatewayVideo(j.req.Context())
			if err != nil {
				if j.req.Context().Err() != nil {
					finishGatewayVideo(&task, nil, j.req.Context().Err())
				} else {
					// A database error may have an unknown commit outcome. Only
					// the timeout sweep should resolve an unconfirmed claim.
					common.SysError(common.LogText("failed to claim video task %s", task.TaskID))
				}
				return
			}
			if !claimed {
				return
			}
			output, err := j.Generate()
			if err != nil {
				finishGatewayVideo(&task, nil, err)
				return
			}
			finishGatewayVideo(&task, output.artifact, nil)
		})
	})
}

func finishGatewayVideo(task *model.Task, video *model.VideoArtifact, failure error) {
	task.FinishTime = time.Now().Unix()
	task.VideoDeadline = nil
	task.Progress = "100%"
	if failure == nil {
		task.Status = model.TaskStatusSuccess
		task.PrivateData.Video = video
	} else {
		task.Status = model.TaskStatusFailure
		task.FailReason = failure.Error()
		if errors.Is(failure, context.DeadlineExceeded) {
			task.FailReason = "Task timed out"
		} else if errors.Is(failure, context.Canceled) {
			task.FailReason = errGenerateVideo.Error()
		}
	}
	won, err := task.UpdateWithStatus(model.TaskStatusInProgress)
	if err != nil {
		// A later sweep can resolve an interrupted write. Do not delete the
		// object if the database might have committed the success.
		common.SysError(common.LogText("failed to update video task %s", task.TaskID))
		return
	}
	if !won {
		if video != nil {
			_ = os.Remove(filepath.Join(videoDirectory(), video.Object))
		}
		return
	}
	// Submission has already charged the validated task request. Only the
	// winner of the terminal transition may reverse that charge.
	perfmetrics.RecordTaskResult(task, &relaycommon.TaskInfo{Status: string(task.Status), Reason: task.FailReason})
	if failure != nil {
		if task.Quota != 0 {
			RefundTaskQuota(context.Background(), task, task.FailReason)
		} else {
			task.PrivateData.QuotaData.Adjust(task.UserId, task.PrivateData.TokenId, task.ChannelId, 0, -1)
		}
	}
	reportFinalTask(task)
}

// ServeGatewayVideo is called only after the usual task/owner or signed
// artifact checks. An expired local object must never fall back to a vendor.
func ServeGatewayVideo(c *gin.Context, task *model.Task) error {
	video := task.PrivateData.Video
	if video == nil || video.ExpiresAt <= time.Now().Unix() || !videoObject.MatchString(video.Object) {
		return errVideoStorage
	}
	root, err := os.OpenRoot(videoDirectory())
	if err != nil {
		return errVideoStorage
	}
	defer root.Close()
	f, err := root.Open(video.Object)
	if err != nil {
		return errVideoStorage
	}
	defer f.Close()
	c.Header("Cache-Control", "private, no-store")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("Content-Type", video.MIME)
	http.ServeContent(c.Writer, c.Request, "video", time.Unix(task.FinishTime, 0), f)
	return nil
}

func SweepGatewayVideos(now int64) {
	if common.IsMasterNode {
		tasks, err := model.TimedOutGatewayVideos(now)
		if err != nil {
			common.SysError(common.LogText("failed to query overdue video tasks"))
		}
		for _, task := range tasks {
			finishGatewayVideo(task, nil, context.DeadlineExceeded)
		}
	}
	// The expiry is part of the generated object name. This also reclaims
	// partial files left by a crash or by removal of the associated task.
	root, err := os.OpenRoot(videoDirectory())
	if err != nil {
		return
	}
	defer root.Close()
	dir, err := root.Open(".")
	if err != nil {
		return
	}
	defer dir.Close()
	for {
		entries, err := dir.ReadDir(128)
		for _, entry := range entries {
			matches := videoObject.FindStringSubmatch(entry.Name())
			if len(matches) == 0 || !entry.Type().IsRegular() {
				continue
			}
			expiry, parseErr := strconv.ParseInt(matches[1], 10, 64)
			if parseErr == nil && expiry <= now {
				if removeErr := root.Remove(entry.Name()); removeErr != nil && !errors.Is(removeErr, os.ErrNotExist) {
					common.SysError(common.LogText("failed to remove expired video"))
				}
			}
		}
		if err != nil {
			return
		}
	}
}

func StartGatewayVideoMaintenance() {
	videoWorkers.Go(func() {
		ticker := time.NewTicker(time.Minute)
		defer ticker.Stop()
		for videoContext.Err() == nil {
			SweepGatewayVideos(time.Now().Unix())
			select {
			case <-videoContext.Done():
				return
			case <-ticker.C:
			}
		}
	})
}

// WaitGatewayVideos runs after HTTP handlers drain and before accounting
// batches are flushed. Any unfinished requests are cancelled and refunded.
func WaitGatewayVideos(ctx context.Context) error {
	stopVideoWorkers()
	done := make(chan struct{})
	go func() { videoWorkers.Wait(); close(done) }()
	return common.WaitForShutdown(ctx, done)
}
