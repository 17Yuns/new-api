package service

import (
	"context"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

const relayObservationKey = "relay_observation"

// Active is a gauge, all other values cover the most recent sixty seconds.
// Count attempts, including retries, at the same boundary as capacity leases.
type ChannelActivity struct {
	Active        int   `json:"active"`
	Started       int   `json:"started"`
	Succeeded     int   `json:"succeeded"`
	Failed        int   `json:"failed"`
	Cancelled     int   `json:"cancelled"`
	Rejected      int   `json:"rejected"`
	Retries       int   `json:"retries"`
	DurationMS    int64 `json:"duration_ms"`
	ResponseBytes int64 `json:"response_bytes"`
}

func (a *ChannelActivity) merge(b ChannelActivity) {
	a.Active += b.Active
	a.Started += b.Started
	a.Succeeded += b.Succeeded
	a.Failed += b.Failed
	a.Cancelled += b.Cancelled
	a.Rejected += b.Rejected
	a.Retries += b.Retries
	a.DurationMS += b.DurationMS
	a.ResponseBytes += b.ResponseBytes
}

type activitySecond struct {
	at     int64
	totals ChannelActivity
}

type channelWindow struct {
	active  int
	seconds [60]activitySecond
}

type relayMonitor struct {
	worker     string
	policyMu   sync.Mutex
	policy     atomic.Pointer[model.RelayTracePolicy]
	countersMu sync.Mutex
	channels   map[int]*channelWindow
	pendingMu  sync.Mutex
	pending    map[*relayObservation]struct{}
	completed  map[*relayObservation]struct{}
	published  bool
	ready      chan struct{}
	bytes      atomic.Int64
	dropped    atomic.Uint64
}

var activeRelayMonitor atomic.Pointer[relayMonitor]

func (m *relayMonitor) count(id int, delta ChannelActivity, now int64) {
	m.countersMu.Lock()
	defer m.countersMu.Unlock()
	window := m.channels[id]
	if window == nil {
		window = &channelWindow{}
		m.channels[id] = window
	}
	window.active += delta.Active
	delta.Active = 0
	s := &window.seconds[now%60]
	if s.at != now {
		*s = activitySecond{at: now}
	}
	s.totals.merge(delta)
}

func (m *relayMonitor) activity(now int64) map[int]ChannelActivity {
	m.countersMu.Lock()
	defer m.countersMu.Unlock()
	result := make(map[int]ChannelActivity, len(m.channels))
	for id, w := range m.channels {
		activity := ChannelActivity{Active: w.active}
		for i := range w.seconds {
			if w.seconds[i].at > now-60 {
				activity.merge(w.seconds[i].totals)
			}
		}
		if activity == (ChannelActivity{}) {
			delete(m.channels, id)
			continue
		}
		result[id] = activity
	}
	return result
}

type ChannelActivityReport struct {
	Channels map[int]ChannelActivity `json:"channels"`
	Dropped  uint64                  `json:"dropped"`
}

func CurrentChannelActivity(ctx context.Context) (ChannelActivityReport, error) {
	now := time.Now()
	m := activeRelayMonitor.Load()
	if m == nil {
		return ChannelActivityReport{Channels: map[int]ChannelActivity{}}, nil
	}
	report := ChannelActivityReport{Channels: m.activity(now.Unix()), Dropped: m.dropped.Load()}
	others, err := model.OtherChannelActivity(ctx, m.worker, now)
	if err != nil {
		return ChannelActivityReport{}, err
	}
	for _, snapshot := range others {
		var other ChannelActivityReport
		if err := common.Unmarshal(snapshot.Counters, &other); err != nil {
			return ChannelActivityReport{}, err
		}
		report.Dropped += other.Dropped
		for id, values := range other.Channels {
			combined := report.Channels[id]
			combined.merge(values)
			report.Channels[id] = combined
		}
	}
	return report, nil
}

func newRelayMonitor() *relayMonitor {
	return &relayMonitor{
		worker: uuid.NewString(), channels: make(map[int]*channelWindow),
		pending: make(map[*relayObservation]struct{}), completed: make(map[*relayObservation]struct{}),
		ready: make(chan struct{}, 1),
	}
}

// One writer orders live updates and completions. Network handlers never wait
// for the DB or for an SSE fragment to be serialized, sanitized or encrypted.
func StartRelayMonitor() func() {
	m := newRelayMonitor()
	m.refreshPolicy()
	activeRelayMonitor.Store(m)
	stop := make(chan struct{})
	var workers sync.WaitGroup
	workers.Go(func() {
		second := time.NewTicker(time.Second)
		defer second.Stop()
		for {
			select {
			case <-stop:
				m.flush(true)
				return
			case <-m.ready:
				m.flush(false)
			case <-second.C:
				m.flush(true)
			}
		}
	})
	// A busy trace writer must not delay capacity gauges or policy refresh.
	workers.Go(func() {
		second := time.NewTicker(time.Second)
		defer second.Stop()
		cleanup := time.NewTicker(time.Minute)
		defer cleanup.Stop()
		for {
			select {
			case <-stop:
				return
			case <-second.C:
				m.refreshPolicy()
				m.publishActivity()
			case <-cleanup.C:
				if p := m.policy.Load(); p != nil {
					ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
					err := model.CleanupRelayTraces(ctx, *p, time.Now())
					cancel()
					if err != nil {
						common.SysError(common.LogText("Failed to clean up relay traces"))
					}
				}
			}
		}
	})
	return sync.OnceFunc(func() {
		activeRelayMonitor.CompareAndSwap(m, nil)
		close(stop)
		workers.Wait()
	})
}

func RefreshRelayTracePolicy() {
	if m := activeRelayMonitor.Load(); m != nil {
		m.refreshPolicy()
	}
}

func (m *relayMonitor) refreshPolicy() {
	m.policyMu.Lock()
	defer m.policyMu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	p, err := model.ReadRelayTracePolicy(ctx)
	if err != nil {
		m.policy.Store(nil)
		return
	}
	m.policy.Store(&p)
}

func (m *relayMonitor) publishActivity() {
	now := time.Now()
	report := ChannelActivityReport{Channels: m.activity(now.Unix()), Dropped: m.dropped.Load()}
	if len(report.Channels) == 0 && !m.published {
		return
	}
	data, err := common.Marshal(report)
	if err != nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	if model.SaveChannelActivity(ctx, model.ChannelActivitySnapshot{Worker: m.worker, SeenMS: now.UnixMilli(), Counters: data}) != nil {
		common.SysError(common.LogText("Failed to publish channel activity"))
		return
	}
	m.published = len(report.Channels) != 0
}

type relayObservation struct {
	mu             sync.Mutex
	monitor        *relayMonitor
	policy         model.RelayTracePolicy
	row            model.RelayTrace
	keys           traceCredentials
	capture        *relayCapture
	dirty          bool
	sent           time.Time
	started        time.Time
	attemptStart   time.Time
	attemptBytes   int64
	attemptOutcome string
	clientDone     bool
	clientFailed   bool
}

func observation(c *gin.Context) *relayObservation {
	if c == nil {
		return nil
	}
	v, _ := c.Get(relayObservationKey)
	o, _ := v.(*relayObservation)
	return o
}

func (o *relayObservation) running() *model.RelayAttempt {
	attempts := o.row.Attempts
	if len(attempts) == 0 || attempts[len(attempts)-1].Status != "running" {
		return nil
	}
	return &attempts[len(attempts)-1]
}

func (o *relayObservation) beginAttempt(c *gin.Context, info *relaycommon.RelayInfo, denied *types.NewAPIError) {
	id := common.GetContextKeyInt(c, constant.ContextKeyChannelId)
	if id <= 0 {
		return
	}
	now := time.Now()
	o.mu.Lock()
	defer o.mu.Unlock()
	o.keys = o.keys.include(common.GetContextKeyString(c, constant.ContextKeyChannelKey))
	if info.ChannelMeta != nil {
		o.keys = o.keys.include(info.ApiKey)
	}
	a := model.RelayAttempt{ChannelID: id, ChannelName: o.label(common.GetContextKeyString(c, constant.ContextKeyChannelName), 128),
		Provider: constant.GetChannelTypeName(common.GetContextKeyInt(c, constant.ContextKeyChannelType)), StartedMS: now.UnixMilli(), Status: "running"}
	delta := ChannelActivity{Active: 1, Started: 1}
	if len(o.row.Attempts) > 0 {
		delta.Retries = 1
	}
	if denied != nil {
		a.Status = "rejected"
		a.HTTPStatus = denied.StatusCode
		delta = ChannelActivity{Rejected: 1}
	}
	o.monitor.count(id, delta, now.Unix())
	o.attemptStart = now
	o.attemptOutcome = "failed"
	o.attemptBytes = o.row.ResponseBytes
	if o.row.ModelName == "" {
		o.row.ModelName = o.label(info.OriginModelName, 191)
	}
	o.row.IsStream = info.IsStream
	if origin := common.GetContextKeyString(c, constant.ContextKeyUpstreamRequestOrigin); info.IsStream && (strings.HasPrefix(origin, "wss://") || strings.HasPrefix(origin, "ws://")) {
		if u, err := url.Parse(origin); err == nil {
			a.Host = o.label(u.Host, 255)
		}
	}
	a.Number = len(o.row.Attempts) + 1
	o.row.Attempts = append(o.row.Attempts, a)
	o.dirty = true
}

// ObserveRelayUpstream records the actual destination, never its path, query,
// userinfo, provider credentials or the provider's response body.
func ObserveRelayUpstream(c *gin.Context, target *url.URL, status int) {
	o := observation(c)
	if o == nil || target == nil {
		return
	}
	o.observeTarget(target, status)
}

func (o *relayObservation) observeTarget(target *url.URL, status int) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if a := o.running(); a != nil {
		a.Host = o.label(target.Host, 255)
		a.UpstreamStatus = status
		o.dirty = true
	}
}

func ObserveRelayResult(c *gin.Context, status int, success bool) {
	o := observation(c)
	if o == nil {
		return
	}
	o.mu.Lock()
	defer o.mu.Unlock()
	if a := o.running(); a != nil {
		a.HTTPStatus = status
		if success {
			o.attemptOutcome = "success"
		} else {
			o.attemptOutcome = "failed"
		}
	}
}

func ObserveRelayError(c *gin.Context, apiErr *types.NewAPIError) {
	if apiErr != nil {
		ObserveRelayResult(c, apiErr.StatusCode, false)
		return
	}
	ObserveRelayResult(c, 0, true)
}

func (o *relayObservation) endAttempt(c *gin.Context, info *relaycommon.RelayInfo) {
	now := time.Now()
	o.mu.Lock()
	defer o.mu.Unlock()
	a := o.running()
	if a == nil {
		return
	}
	a.DurationMS = now.Sub(o.attemptStart).Milliseconds()
	a.Status = o.attemptOutcome
	if info.ChannelMeta != nil {
		a.Model = o.label(info.UpstreamModelName, 191)
	}
	o.row.IsStream = o.row.IsStream || info.IsStream
	if stream := info.StreamStatus; stream != nil {
		result := stream.OutcomeSnapshot()
		switch {
		case result.EndReason == relaycommon.StreamEndReasonClientGone || result.Response == relaycommon.ResponseOutcomeCancelled:
			a.Status = "cancelled"
		case !stream.IsNormalEnd() || result.HasErrors || result.Response != relaycommon.ResponseOutcomeUnknown && result.Response != relaycommon.ResponseOutcomeCompleted:
			a.Status = "failed"
		}
	}
	if c.Request.Context().Err() == context.Canceled {
		a.Status = "cancelled"
	}
	delta := ChannelActivity{Active: -1, DurationMS: a.DurationMS, ResponseBytes: o.row.ResponseBytes - o.attemptBytes}
	switch a.Status {
	case "success":
		delta.Succeeded = 1
	case "cancelled":
		delta.Cancelled = 1
	default:
		delta.Failed = 1
	}
	o.monitor.count(a.ChannelID, delta, now.Unix())
	o.dirty = true
	if o.clientDone {
		o.finish(now)
	}
}

func (o *relayObservation) finish(now time.Time) {
	o.row.FinishedMS = now.UnixMilli()
	o.row.Status = "success"
	if n := len(o.row.Attempts); n > 0 {
		o.row.Status = o.row.Attempts[n-1].Status
	}
	if o.clientFailed && o.row.Status != "cancelled" && o.row.Status != "rejected" {
		o.row.Status = "failed"
	}
	o.dirty = true
	if o.policy.Enabled {
		o.monitor.pendingMu.Lock()
		o.monitor.completed[o] = struct{}{}
		wake := len(o.monitor.completed) == 32
		o.monitor.pendingMu.Unlock()
		if wake {
			select {
			case o.monitor.ready <- struct{}{}:
			default:
			}
		}
	}
}

func (m *relayMonitor) flush(includeActive bool) {
	m.pendingMu.Lock()
	source := m.completed
	if includeActive {
		source = m.pending
	}
	pending := make([]*relayObservation, 0, len(source))
	for o := range source {
		pending = append(pending, o)
	}
	m.pendingMu.Unlock()
	if len(pending) == 0 {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	now := time.Now()
	rows := make([]model.RelayTrace, 0, 24)
	size := 0
	for _, o := range pending {
		if ctx.Err() != nil {
			// Unvisited records remain queued. Account for any partial batch
			// already removed from the completed queue.
			m.dropped.Add(uint64(len(rows)))
			return
		}
		o.mu.Lock()
		p := m.policy.Load()
		finished := o.row.FinishedMS != 0
		if o.capture != nil && (p == nil || !p.Enabled || !p.Capture || !o.row.Redacted && !p.AllowsOriginal(o.row.Revision)) {
			m.bytes.Add(-o.capture.reserved)
			o.capture = nil
		}
		if !finished && (!includeActive || !o.dirty && now.Sub(o.sent) < 5*time.Second) {
			o.mu.Unlock()
			continue
		}
		row := o.row
		row.UpdatedMS = now.UnixMilli()
		row.Attempts = append([]model.RelayAttempt{}, o.row.Attempts...)
		if a := o.running(); a != nil {
			row.Attempts[len(row.Attempts)-1].DurationMS = now.Sub(o.attemptStart).Milliseconds()
		}
		var capture *relayCapture
		if o.capture != nil {
			capture = o.capture.snapshot()
			capture.keys = o.keys
		}
		o.dirty = false
		o.sent = now
		if finished {
			m.pendingMu.Lock()
			delete(m.pending, o)
			delete(m.completed, o)
			m.pendingMu.Unlock()
			if o.capture != nil {
				m.bytes.Add(-o.capture.reserved)
				o.capture = nil
			}
			o.keys = nil
		}
		o.mu.Unlock()
		if p == nil {
			if finished {
				m.dropped.Add(1)
			}
			continue
		}
		if !p.Enabled {
			continue
		}
		attempts, err := common.Marshal(row.Attempts)
		if err != nil {
			m.dropped.Add(1)
			continue
		}
		row.RouteData = string(attempts)
		if capture != nil {
			if err := row.SealPayload(capture.payload(row.Redacted)); err != nil {
				m.dropped.Add(1)
			}
		}
		rows = append(rows, row)
		size += len(row.Encrypted) + len(row.RouteData)
		if len(rows) >= 24 || size >= 1<<20 {
			m.store(ctx, rows)
			rows = rows[:0]
			size = 0
		}
	}
	m.store(ctx, rows)
}

func (m *relayMonitor) store(ctx context.Context, rows []model.RelayTrace) {
	if len(rows) == 0 {
		return
	}
	if err := model.StoreRelayTraces(ctx, rows); err != nil {
		m.dropped.Add(uint64(len(rows)))
		common.SysError(common.LogText("Failed to store relay trace batch"))
	}
}

func (o *relayObservation) label(s string, limit int) string {
	if len(s) > limit || strings.ContainsAny(s, "\r\n\x00") || o.keys.sensitive(s) {
		return "[filtered]"
	}
	return strings.Clone(strings.ToValidUTF8(s, ""))
}
