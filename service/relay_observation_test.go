package service

import (
	"bytes"
	"context"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func newTestRelayMonitor(t *testing.T) *relayMonitor {
	t.Helper()
	setupAuthSessionTestDB(t)
	require.NoError(t, model.DB.AutoMigrate(&model.RelayTrace{}, &model.RelayTraceChannel{}, &model.RelayTracePolicy{}, &model.ChannelActivitySnapshot{}))
	m := newRelayMonitor()
	m.refreshPolicy()
	require.NotNil(t, m.policy.Load())
	previous := activeRelayMonitor.Swap(m)
	t.Cleanup(func() { activeRelayMonitor.Store(previous) })
	return m
}

func newObservedRelay(t *testing.T, id, body string) (*gin.Context, *httptest.ResponseRecorder, func()) {
	t.Helper()
	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Set("id", 61)
	c.Set(common.RequestIdKey, id)
	c.Set("token_id", 51)
	c.Set("token_key", "clientopaquevalue")
	c.Set("channel_id", 7)
	c.Set("channel_name", "first")
	c.Set("channel_type", 1)
	c.Request = httptest.NewRequest("POST", "/v1/responses?key=never-store-query", strings.NewReader(body))
	c.Request.Header.Set("Content-Type", "application/json")
	c.Request.Header.Set("Authorization", "Bearer dashboard-value")
	c.Request.Header.Set("Cookie", "signed-cookie")
	c.Request.Header.Set("X-Custom", "other-secret")
	finish := BeginRelayObservation(c)
	received, err := io.ReadAll(c.Request.Body)
	require.NoError(t, err)
	require.Equal(t, body, string(received))
	return c, rec, finish
}

func TestRelayActivityAndRetryTrace(t *testing.T) {
	m := newTestRelayMonitor(t)
	p := *m.policy.Load()
	require.True(t, p.Redact)
	p.Redact = false
	p.RawSince, p.Revision = 1, 1
	require.NoError(t, model.DB.Create(&p).Error)
	m.refreshPolicy()
	const question = `{"model":"chat","messages":[{"content":"ordinary text","password":"sensitive-password","apiKey":"sensitive-key"}],"context":{"access_token":"sensitive-token"}}`
	c, w, finish := newObservedRelay(t, "server-1", question)
	info := &relaycommon.RelayInfo{OriginModelName: "chat", IsStream: true}
	release, err := AcquireRelayCapacity(c, info)
	require.Nil(t, err)
	destination, parseErr := url.Parse("https://user:secret@first.test/api/path?key=never-store-target")
	require.NoError(t, parseErr)
	ObserveRelayUpstream(c, destination, 503)
	activity, e := CurrentChannelActivity(t.Context())
	require.NoError(t, e)
	assert.Equal(t, 1, activity.Channels[7].Active)
	assert.Equal(t, 1, activity.Channels[7].Started)
	ObserveRelayResult(c, 503, false)
	release()
	release()
	c.Set("channel_id", 8)
	c.Set("channel_name", "second")
	release, err = AcquireRelayCapacity(c, info)
	require.Nil(t, err)
	ObserveRelayUpstream(c, &url.URL{Scheme: "https", Host: "second.test"}, 200)
	c.Header("Set-Cookie", "credential")
	c.Header("Content-Type", "text/event-stream")
	const event = "data: {\"delta\":\"ordinary reply\",\"api_key\":\"upstream-secret\"}\n\n"
	_, e = c.Writer.WriteString(event[:10])
	require.NoError(t, e)
	c.Writer.Flush()
	assert.True(t, w.Flushed)
	assert.Equal(t, event[:10], w.Body.String())
	_, e = c.Writer.Write([]byte(event[10:]))
	require.NoError(t, e)
	m.flush(true)
	detail, e := model.FindRelayTrace(t.Context(), p, "server-1")
	require.NoError(t, e)
	require.NotNil(t, detail.Payload)
	require.Len(t, detail.Attempts, 2)
	assert.Equal(t, "failed", detail.Attempts[0].Status)
	assert.Equal(t, 503, detail.Attempts[0].UpstreamStatus)
	assert.Equal(t, "first.test", detail.Attempts[0].Host)
	assert.Equal(t, "running", detail.Attempts[1].Status)
	assert.Equal(t, "second.test", detail.Attempts[1].Host)
	assert.Equal(t, "running", detail.Status)
	assert.Contains(t, detail.Payload.RequestBody, "ordinary text")
	assert.Contains(t, detail.Payload.ResponseBody, "ordinary reply")
	data, e := common.Marshal(detail)
	require.NoError(t, e)
	for _, secret := range []string{"never-store-query", "never-store-target", "signed-cookie", "dashboard-value", "other-secret", "sensitive-password", "sensitive-key", "sensitive-token", "upstream-secret", "credential"} {
		assert.NotContains(t, string(data), secret)
	}
	assert.NotContains(t, string(detail.Encrypted), "ordinary")
	assert.Equal(t, event, w.Body.String())
	ObserveRelayResult(c, 0, true)
	release()
	finish()
	m.flush(true)
	rows, e := model.SearchRelayTraces(t.Context(), p, model.RelayTraceSearch{UserID: 61, Model: "chat", ChannelID: 7, Status: "success"})
	require.NoError(t, e)
	require.Len(t, rows, 1)
	assert.Nil(t, rows[0].Payload)
	assert.Empty(t, rows[0].Encrypted)
	assert.Equal(t, "success", rows[0].Attempts[1].Status)
	assert.Equal(t, int64(len(event)), rows[0].ResponseBytes)
	assert.Equal(t, int64(len(question)), rows[0].RequestBytes)
	activity, e = CurrentChannelActivity(t.Context())
	require.NoError(t, e)
	assert.Zero(t, activity.Channels[7].Active)
	assert.Equal(t, 1, activity.Channels[7].Failed)
	assert.Zero(t, activity.Channels[8].Active)
	assert.Equal(t, 1, activity.Channels[8].Retries)
	assert.Equal(t, 1, activity.Channels[8].Succeeded)
	p.Redact = true
	detail, e = model.FindRelayTrace(t.Context(), p, "server-1")
	require.NoError(t, e)
	assert.Nil(t, detail.Payload)
	assert.Equal(t, "restricted", detail.PayloadStatus)
	p.Redact = false
	detail.Encrypted[len(detail.Encrypted)-1] ^= 1
	require.NoError(t, model.DB.Model(detail).UpdateColumn("encrypted", detail.Encrypted).Error)
	tampered, e := model.FindRelayTrace(t.Context(), p, "server-1")
	require.NoError(t, e)
	assert.Nil(t, tampered.Payload)
	assert.Equal(t, "unavailable", tampered.PayloadStatus)
}

func TestRelayRejectionAndStreamFailure(t *testing.T) {
	m := newTestRelayMonitor(t)
	p := *m.policy.Load()
	info := &relaycommon.RelayInfo{OriginModelName: "test"}
	c, _, finish := newObservedRelay(t, "accepted", `{"input":"never in redacted view"}`)
	c.Set("channel_setting", dto.ChannelSettings{ConcurrencyLimit: 1})
	release, apiErr := AcquireRelayCapacity(c, info)
	require.Nil(t, apiErr)
	next, _, stop := newObservedRelay(t, "busy", "{}")
	next.Set("channel_setting", dto.ChannelSettings{ConcurrencyLimit: 1})
	_, apiErr = AcquireRelayCapacity(next, info)
	require.NotNil(t, apiErr)
	next.Status(http.StatusTooManyRequests)
	stop()
	data, err := CurrentChannelActivity(t.Context())
	require.NoError(t, err)
	assert.Equal(t, 1, data.Channels[7].Active)
	assert.Equal(t, 1, data.Channels[7].Rejected)
	assert.Equal(t, 1, data.Channels[7].Started)
	c.Header("Content-Type", "application/json")
	_, err = c.Writer.WriteString(`{"content":"ordinary response","password":"never in redacted view"}`)
	require.NoError(t, err)
	info.StreamStatus = relaycommon.NewStreamStatus()
	info.StreamStatus.MarkFailed("bad", "error", 500)
	info.StreamStatus.SetEndReason(relaycommon.StreamEndReasonDone, nil)
	ObserveRelayError(c, nil)
	release()
	finish()
	m.flush(true)
	failed, err := model.FindRelayTrace(t.Context(), p, "accepted")
	require.NoError(t, err)
	assert.Equal(t, 200, failed.HTTPStatus)
	assert.Equal(t, "failed", failed.Status)
	require.NotNil(t, failed.Payload)
	assert.JSONEq(t, `{"input":"[filtered]"}`, failed.Payload.RequestBody)
	assert.JSONEq(t, `{"content":"[filtered]","password":"[filtered]"}`, failed.Payload.ResponseBody)
	rejected, err := model.FindRelayTrace(t.Context(), p, "busy")
	require.NoError(t, err)
	assert.Equal(t, "rejected", rejected.Status)
	assert.Empty(t, rejected.Attempts[0].Host)
	p.Enabled = false
	m.policy.Store(&p)
	c, _, finish = newObservedRelay(t, "cancelled", "{}")
	ctx, cancel := context.WithCancel(c.Request.Context())
	c.Request = c.Request.WithContext(ctx)
	release, apiErr = AcquireRelayCapacity(c, &relaycommon.RelayInfo{})
	require.Nil(t, apiErr)
	cancel()
	release()
	finish()
	m.flush(true)
	data, err = CurrentChannelActivity(t.Context())
	require.NoError(t, err)
	assert.Equal(t, 1, data.Channels[7].Failed)
	assert.Equal(t, 1, data.Channels[7].Cancelled)
	assert.Zero(t, data.Channels[7].Active)
	rows, err := model.SearchRelayTraces(t.Context(), p, model.RelayTraceSearch{RequestID: "cancelled"})
	require.NoError(t, err)
	assert.Empty(t, rows)
}

func TestRelayWorkerActivityAndExpiry(t *testing.T) {
	m := newTestRelayMonitor(t)
	p := *m.policy.Load()
	now := time.Now()
	m.count(3, ChannelActivity{Active: 1, Started: 2}, now.Unix())
	m.count(3, ChannelActivity{Failed: 1}, now.Unix()-61)
	m.publishActivity()
	other := model.ChannelActivitySnapshot{Worker: "other", SeenMS: now.UnixMilli(), Counters: []byte(`{"channels":{"3":{"active":2,"started":3}}}`)}
	require.NoError(t, model.SaveChannelActivity(t.Context(), other))
	stale := other
	stale.Worker = "dead"
	stale.SeenMS = now.Add(-time.Minute).UnixMilli()
	require.NoError(t, model.SaveChannelActivity(t.Context(), stale))
	report, err := CurrentChannelActivity(t.Context())
	require.NoError(t, err)
	assert.Equal(t, 3, report.Channels[3].Active)
	assert.Equal(t, 5, report.Channels[3].Started)
	assert.Zero(t, report.Channels[3].Failed)
	expired := model.RelayTrace{RequestID: "old", RouteData: "[]", StartedMS: now.Add(-25 * time.Hour).UnixMilli()}
	lost := model.RelayTrace{RequestID: "lost", StartedMS: now.Add(-time.Minute).UnixMilli(), UpdatedMS: now.Add(-time.Minute).UnixMilli(), Status: "running", RouteData: `[{"status":"running","channel_id":3}]`}
	require.NoError(t, model.StoreRelayTraces(t.Context(), []model.RelayTrace{expired, lost}))
	rows, err := model.SearchRelayTraces(t.Context(), p, model.RelayTraceSearch{})
	require.NoError(t, err)
	require.Len(t, rows, 1)
	assert.Equal(t, "interrupted", rows[0].Status)
	assert.Equal(t, "interrupted", rows[0].Attempts[0].Status)
	require.NoError(t, model.CleanupRelayTraces(t.Context(), p, now))
	var count int64
	require.NoError(t, model.DB.Model(&model.RelayTrace{}).Count(&count).Error)
	assert.Equal(t, int64(1), count)
}

func TestRelayBodyCaptureFallsBackSafely(t *testing.T) {
	var buf bytes.Buffer
	writer := multipart.NewWriter(&buf)
	require.NoError(t, writer.WriteField("prompt", "question"))
	require.NoError(t, writer.WriteField("api_key", "credential"))
	part, err := writer.CreateFormFile("upload", "secret-file")
	require.NoError(t, err)
	_, err = io.WriteString(part, "private file bytes")
	require.NoError(t, err)
	require.NoError(t, writer.Close())
	fields, reason := (traceBody{media: writer.FormDataContentType(), data: buf.Bytes()}).filtered(false, 2048)
	assert.Equal(t, "fields", reason)
	assert.JSONEq(t, `{"prompt":["question"],"api_key":["[filtered]"]}`, fields)
	for _, tc := range []struct {
		media, value, reason string
		limit                int
	}{
		{"application/json", `{"key":"private"`, "invalid", 128},
		{"application/json", `{"key":"private"}`, "limit", 9},
		{"image/png", "\x00private", "binary", 128},
		{"text/event-stream", "data: {\"private\":\"incomplete", "partial", 128},
	} {
		b := traceBody{media: tc.media}
		b.append([]byte(tc.value), tc.limit)
		body, reason := b.filtered(false, tc.limit)
		assert.Empty(t, body)
		assert.Equal(t, tc.reason, reason)
	}
}

func TestRelayTracePagesUseStartTimeAndUniqueChannelMembership(t *testing.T) {
	m := newTestRelayMonitor(t)
	now := time.Now().UnixMilli()
	var rows []model.RelayTrace
	for _, r := range []struct {
		id      string
		at      int64
		channel int
	}{
		{"z-first", now - 100, 2}, {"a-second", now, 2}, {"b-third", now, 2}, {"other", now, 12},
	} {
		rows = append(rows, model.RelayTrace{RequestID: r.id, StartedMS: r.at, Status: "success", RouteData: "[]", Attempts: []model.RelayAttempt{{ChannelID: r.channel}, {ChannelID: r.channel}}})
	}
	require.NoError(t, model.StoreRelayTraces(t.Context(), rows))
	p := *m.policy.Load()
	q := model.RelayTraceSearch{ChannelID: 2}
	page, err := model.SearchRelayTraces(t.Context(), p, q)
	require.NoError(t, err)
	require.Len(t, page, 3)
	assert.Equal(t, "b-third", page[0].RequestID)
	require.True(t, q.SetCursor(page[0].Cursor()))
	next, err := model.SearchRelayTraces(t.Context(), p, q)
	require.NoError(t, err)
	require.Len(t, next, 2)
	assert.Equal(t, "a-second", next[0].RequestID)
	assert.Equal(t, "z-first", next[1].RequestID)
	require.NoError(t, model.CleanupRelayTraces(t.Context(), p, time.Now().Add(25*time.Hour)))
	var count int64
	require.NoError(t, model.DB.Model(&model.RelayTraceChannel{}).Count(&count).Error)
	assert.Zero(t, count)
}

func TestRelayTraceOriginalFiltersKnownCredentialsAndNestedFields(t *testing.T) {
	m := newTestRelayMonitor(t)
	p := *m.policy.Load()
	p.Revision, p.RawSince, p.Redact = 1, 1, false
	require.NoError(t, model.DB.Create(&p).Error)
	m.refreshPolicy()
	const body = `{"messages":[{"content":"keep this text"},{"content":"clientopaquevalue"},{"parts":[{"token_value":"raw-token","verification_code":123456,"auth":{"name":"hidden-user"}}]}],"max_tokens":42,"web":"https://example.test/?sig=hidden-query","inner":"{\"password\":\"hidden-password\"}"}`
	c, _, finish := newObservedRelay(t, "credential-check", body)
	c.Set("channel_key", "providerspecialvalue")
	c.Set("channel_name", "providerspecialvalue")
	info := &relaycommon.RelayInfo{OriginModelName: "clientopaquevalue"}
	release, err := AcquireRelayCapacity(c, info)
	require.Nil(t, err)
	c.Header("Server", "providerspecialvalue")
	c.Header("Content-Type", "application/json")
	_, e := c.Writer.WriteString(`{"result":["provider sent providerspecialvalue","clientopaquevalue","normal response"],"otp_code":"one-time","access_token":"hidden-value","usage":{"total_tokens":13}}`)
	require.NoError(t, e)
	ObserveRelayError(c, nil)
	release()
	finish()
	m.flush(true)
	row, e := model.FindRelayTrace(t.Context(), p, "credential-check")
	require.NoError(t, e)
	require.NotNil(t, row.Payload)
	assert.Contains(t, row.Payload.RequestBody, "keep this text")
	assert.Contains(t, row.Payload.ResponseBody, "normal response")
	assert.Contains(t, row.Payload.RequestBody, `"max_tokens":42`)
	assert.Contains(t, row.Payload.ResponseBody, `"total_tokens":13`)
	data, e := common.Marshal(row)
	require.NoError(t, e)
	for _, s := range []string{"clientopaquevalue", "providerspecialvalue", "hidden-value", "hidden-user", "123456", "raw-token", "one-time", "hidden-query", "hidden-password"} {
		assert.NotContains(t, string(data), s)
	}
}

func TestRelayTracePanicKeepsRecoveryAndReleasesCapacity(t *testing.T) {
	m := newTestRelayMonitor(t)
	c, _, finish := newObservedRelay(t, "panic", `{"input":"test"}`)
	release, apiErr := AcquireRelayCapacity(c, &relaycommon.RelayInfo{OriginModelName: "test"})
	require.Nil(t, apiErr)
	require.PanicsWithValue(t, "test handler panic", func() {
		defer finish()
		defer release()
		panic("test handler panic")
	})
	m.flush(false)
	row, err := model.FindRelayTrace(t.Context(), *m.policy.Load(), "panic")
	require.NoError(t, err)
	assert.Equal(t, "failed", row.Status)
	assert.Equal(t, http.StatusInternalServerError, row.HTTPStatus)
	report, err := CurrentChannelActivity(t.Context())
	require.NoError(t, err)
	assert.Zero(t, report.Channels[7].Active)
	assert.Equal(t, 1, report.Channels[7].Failed)
}

func TestRelayTraceCancellationAndMetadataOnly(t *testing.T) {
	m := newTestRelayMonitor(t)
	p := *m.policy.Load()
	p.Capture = false
	p.Revision = 1
	require.NoError(t, model.DB.Create(&p).Error)
	RefreshRelayTracePolicy()
	for _, reason := range []relaycommon.StreamEndReason{relaycommon.StreamEndReasonClientGone, relaycommon.StreamEndReasonDone} {
		c, rec, finish := newObservedRelay(t, string(reason), `{"prompt":"private"}`)
		info := &relaycommon.RelayInfo{OriginModelName: "test", IsStream: true, StreamStatus: relaycommon.NewStreamStatus()}
		release, apiErr := AcquireRelayCapacity(c, info)
		require.Nil(t, apiErr)
		if reason == relaycommon.StreamEndReasonDone {
			info.StreamStatus.MarkCancelled()
		}
		info.StreamStatus.SetEndReason(reason, nil)
		_, err := c.Writer.WriteString("private")
		require.NoError(t, err)
		ObserveRelayError(c, nil)
		release()
		finish()
		m.flush(false)
		row, err := model.FindRelayTrace(t.Context(), p, string(reason))
		require.NoError(t, err)
		assert.Equal(t, "cancelled", row.Status)
		assert.Nil(t, row.Payload)
		assert.Empty(t, row.Encrypted)
		assert.Equal(t, "private", rec.Body.String())
		assert.Equal(t, int64(7), row.ResponseBytes)
	}
	report, err := CurrentChannelActivity(t.Context())
	require.NoError(t, err)
	assert.Equal(t, 2, report.Channels[7].Cancelled)
	assert.Zero(t, report.Channels[7].Failed)
}
