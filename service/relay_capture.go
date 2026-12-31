package service

import (
	"bytes"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
)

// Unknown headers are untrusted. Keep their names for diagnostics but never
// copy arbitrary values (custom authentication headers are common on proxies).
var traceSecret = regexp.MustCompile(`(?i)(?:\b(?:bearer|basic)\s+\S+|\b(?:sk|rk|sess|pat|ghp|gho|xox[baprs])[-_][a-z0-9_.-]{6,}|AIza[0-9a-z_-]{25,}|AKIA[A-Z0-9]{16}|eyJ[a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]+|-----BEGIN [A-Z ]*PRIVATE KEY|(?:password|passwd|secret|authorization|cookie|credential|token(?:[-_ ]?value)?|api[-_ ]?key|signature|security[-_ ]?proof|verification[-_ ]?code|recovery[-_ ]?code|otp)["' ]*\s*[:=]|[a-z0-9]+://[^\s/]+@|https?://\S+\?)`)
var traceSecretField = regexp.MustCompile(`(?i)(?:secret|passw|passwd|passphrase|authorization|cookie|credential|token|session|privatekey|apikey|accesskey|signature|signedurl|securityproof|bearer|^key$|^auth|^jwt|^otp|^pin$|^csrf|^xsrf|^twofa|recoverycode|backupcode|verificationcode|clientkey|^headers$|^proxy$|traceaccess|^totp|^password|^pwd$|^mfacode|^webhookurl$)`)
var traceSeparators = strings.NewReplacer("-", "", "_", "", " ", "", ".", "", ":", "", "[", "", "]", "")

// Some providers use opaque identifiers without a recognizable prefix. Keep
// these references only in the bounded in-flight capture, never in a DB row.
type traceCredentials []string

func (keys traceCredentials) include(value string) traceCredentials {
	if value == "" || slices.Contains(keys, value) {
		return keys
	}
	return append(keys, value)
}

func (keys traceCredentials) sensitive(value string) bool {
	for _, key := range keys {
		if strings.Contains(value, key) {
			return true
		}
	}
	return traceSecret.MatchString(value)
}

func (keys traceCredentials) headers(h http.Header, redact bool) http.Header {
	out := make(http.Header)
	remaining := 8192
	for name, values := range h {
		if len(name) > 128 || keys.sensitive(name) || len(out) >= 96 {
			continue
		}
		key := http.CanonicalHeaderKey(name)
		allow := false
		switch key {
		case "Content-Type", "Content-Length", "Content-Encoding", "Accept", "Accept-Encoding", "Transfer-Encoding", "Cache-Control", "Connection", "Retry-After", "Date", "Anthropic-Version", "X-Ratelimit-Remaining-Requests", "X-Ratelimit-Limit-Requests":
			allow = true
		case "User-Agent", "Accept-Language", "X-Request-Id", "Request-Id", "X-New-Api-Request-Id", "Openai-Processing-Ms", "Server", "Server-Timing", "X-Forwarded-For", "X-Real-Ip":
			allow = !redact
		}
		if !allow {
			out.Set(key, "[filtered]")
			continue
		}
		for i, v := range values {
			if i >= 4 || len(v) > 1024 || len(v) > remaining || strings.ContainsAny(v, "\r\n\x00") || keys.sensitive(v) {
				out.Add(key, "[filtered]")
				break
			}
			if key == "Content-Type" {
				v, _, _ = mime.ParseMediaType(v)
			}
			remaining -= len(v)
			out.Add(key, strings.Clone(v))
		}
	}
	return out
}

type traceBody struct {
	media   string
	data    []byte
	omitted string
}

func (b *traceBody) append(p []byte, limit int) {
	if b.omitted != "" || len(p) == 0 {
		return
	}
	if len(p) > limit-len(b.data) {
		b.omitted = "limit"
		b.data = nil
		return
	}
	b.data = append(b.data, p...)
}

type relayCapture struct {
	keys            traceCredentials
	request         traceBody
	response        traceBody
	requestHeaders  http.Header
	responseHeaders http.Header
	reserved        int64
	limit           int
}

func (c *relayCapture) snapshot() *relayCapture {
	clone := *c
	clone.request.data = bytes.Clone(c.request.data)
	clone.response.data = bytes.Clone(c.response.data)
	return &clone
}

func (c *relayCapture) payload(redact bool) *model.RelayTracePayload {
	p := &model.RelayTracePayload{RequestHeaders: c.requestHeaders, ResponseHeaders: c.responseHeaders}
	p.RequestBody, p.RequestOmitted = c.request.filtered(redact, c.limit, c.keys...)
	p.ResponseBody, p.ResponseOmitted = c.response.filtered(redact, c.limit, c.keys...)
	return p
}

func (keys traceCredentials) filterValue(v any, redact bool, depth int) any {
	if depth > 48 {
		return "[filtered]"
	}
	switch value := v.(type) {
	case string:
		if redact || strings.HasPrefix(strings.TrimSpace(value), "data:") || keys.sensitive(value) {
			return "[filtered]"
		}
	case map[string]any:
		for key, child := range value {
			if len(key) > 128 || strings.ContainsAny(key, "\x00\r\n") || keys.sensitive(key) {
				delete(value, key)
				continue
			}
			field := traceSeparators.Replace(key)
			if traceSecretField.MatchString(field) {
				// Preserve only known numeric token counters and limits.
				if _, numeric := child.(float64); numeric {
					switch strings.ToLower(field) {
					case "maxtokens", "maxcompletiontokens", "maxoutputtokens", "inputtokens", "outputtokens", "prompttokens", "completiontokens", "cachedtokens", "totaltokens", "reasoningtokens":
						continue
					}
				}
				value[key] = "[filtered]"
				continue
			}
			value[key] = keys.filterValue(child, redact, depth+1)
		}
	case []any:
		for i, child := range value {
			value[i] = keys.filterValue(child, redact, depth+1)
		}
	}
	return v
}

func (keys traceCredentials) filterJSON(data []byte, redact bool) ([]byte, bool) {
	var value any
	if common.Unmarshal(data, &value) != nil {
		return nil, false
	}
	filtered, err := common.Marshal(keys.filterValue(value, redact, 0))
	return filtered, err == nil
}

// Preserve complete JSON events only. A partial or malformed frame must never
// be copied as plaintext as a fallback when parsing or sanitization fails.
func (b traceBody) filtered(redact bool, limit int, credentials ...string) (string, string) {
	keys := traceCredentials(credentials)
	if b.omitted != "" {
		return "", b.omitted
	}
	if len(b.data) == 0 {
		return "", ""
	}
	media, params, _ := mime.ParseMediaType(b.media)
	if media == "multipart/form-data" && params["boundary"] != "" {
		r := multipart.NewReader(bytes.NewReader(b.data), params["boundary"])
		fields := make(map[string][]string)
		for n := range 129 {
			part, err := r.NextPart()
			if err == io.EOF {
				break
			}
			if err != nil || n == 128 {
				return "", "invalid"
			}
			name := part.FormName()
			if name == "" || strings.ContainsAny(name, "\x00\r\n") || part.FileName() != "" || len(name) > 128 || keys.sensitive(name) {
				continue
			}
			data, err := io.ReadAll(part)
			if err != nil || !utf8.Valid(data) || bytes.IndexByte(data, 0) >= 0 {
				continue
			}
			value := string(data)
			if redact || traceSecretField.MatchString(traceSeparators.Replace(name)) || keys.sensitive(value) {
				value = "[filtered]"
			}
			fields[name] = append(fields[name], value)
		}
		data, err := common.Marshal(fields)
		if err != nil || len(data) > limit {
			return "", "limit"
		}
		return string(data), "fields"
	}
	if !utf8.Valid(b.data) || bytes.IndexByte(b.data, 0) >= 0 {
		return "", "binary"
	}
	switch {
	case media == "text/event-stream" || media == "application/x-ndjson":
		var out strings.Builder
		incomplete := false
		for line := range bytes.SplitSeq(b.data, []byte("\n")) {
			line = bytes.TrimSpace(line)
			if len(line) == 0 {
				continue
			}
			if media == "text/event-stream" {
				var ok bool
				line, ok = bytes.CutPrefix(line, []byte("data:"))
				if !ok {
					continue
				}
				line = bytes.TrimSpace(line)
				if bytes.Equal(line, []byte("[DONE]")) {
					out.WriteString("data: [DONE]\n\n")
					if out.Len() > limit {
						return "", "limit"
					}
					continue
				}
			}
			event, ok := keys.filterJSON(line, redact)
			if !ok {
				incomplete = true
				continue
			}
			if media == "text/event-stream" {
				out.WriteString("data: ")
			}
			out.Write(event)
			out.WriteByte('\n')
			if media == "text/event-stream" {
				out.WriteByte('\n')
			}
			if out.Len() > limit {
				return "", "limit"
			}
		}
		if incomplete {
			return out.String(), "partial"
		}
		return out.String(), ""
	case media == "" || media == "application/json" || strings.HasSuffix(media, "+json") || media == "text/plain":
		data, ok := keys.filterJSON(b.data, redact)
		if !ok {
			return "", "invalid"
		}
		if len(data) > limit {
			return "", "limit"
		}
		return string(data), ""
	default:
		return "", "binary"
	}
}

type relayTraceReader struct {
	io.ReadCloser
	o *relayObservation
}

func (r *relayTraceReader) Read(p []byte) (int, error) {
	n, err := r.ReadCloser.Read(p)
	if n > 0 {
		r.o.recordRequest(p[:n])
	}
	return n, err
}

func (o *relayObservation) recordRequest(p []byte) {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.row.RequestBytes += int64(len(p))
	if o.capture != nil {
		o.capture.request.append(p, o.capture.limit)
	}
	o.dirty = true
}

type relayTraceWriter struct {
	gin.ResponseWriter
	o *relayObservation
}

func (w *relayTraceWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

func (w *relayTraceWriter) Write(b []byte) (int, error) {
	n, err := w.ResponseWriter.Write(b)
	if n > 0 {
		w.o.recordResponse(w.Header(), w.Status(), b[:n])
	}
	return n, err
}

func (w *relayTraceWriter) WriteString(s string) (int, error) {
	n, err := w.ResponseWriter.WriteString(s)
	if n > 0 {
		w.o.recordResponse(w.Header(), w.Status(), []byte(s[:n]))
	}
	return n, err
}

func (o *relayObservation) recordResponse(h http.Header, status int, b []byte) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.row.ResponseBytes == 0 {
		o.row.FirstByteMS = time.Since(o.started).Milliseconds()
		o.row.HTTPStatus = status
		if o.capture != nil {
			o.capture.responseHeaders = o.keys.headers(h, o.policy.Redact)
			o.capture.response.media = h.Get("Content-Type")
		}
	}
	o.row.ResponseBytes += int64(len(b))
	if o.capture != nil {
		o.capture.response.append(b, o.capture.limit)
	}
	o.dirty = true
}

// BeginRelayObservation runs only for authenticated relay requests. It leaves
// body parsing, storage ownership, backpressure and response flushing unchanged.
func BeginRelayObservation(c *gin.Context) func() {
	m := activeRelayMonitor.Load()
	id := c.GetString(common.RequestIdKey)
	if m == nil || c.GetInt("id") <= 0 || id == "" || observation(c) != nil {
		return func() {}
	}
	now := time.Now()
	o := &relayObservation{monitor: m, started: now, dirty: true, row: model.RelayTrace{
		RequestID: id, UserID: c.GetInt("id"), TokenID: common.GetContextKeyInt(c, constant.ContextKeyTokenId),
		Route: c.Request.Method + " " + c.FullPath(), StartedMS: now.UnixMilli(), Status: "running",
	}}
	c.Set(relayObservationKey, o)
	o.keys = traceCredentials(nil).include(common.GetContextKeyString(c, constant.ContextKeyTokenKey))
	o.keys = o.keys.include(common.GetContextKeyString(c, constant.ContextKeyChannelKey))
	// Count outgoing bytes even if content tracing is disabled.
	c.Writer = &relayTraceWriter{ResponseWriter: c.Writer, o: o}
	if p := m.policy.Load(); p != nil && p.Enabled {
		o.policy = *p
		o.row.Redacted = p.Redact
		o.row.Revision = p.Revision
		if p.Capture {
			limit := p.BodyKiB * 1024
			reserved := int64(limit*2 + 16384)
			if m.bytes.Add(reserved) <= 128<<20 {
				o.capture = &relayCapture{limit: limit, reserved: reserved, requestHeaders: o.keys.headers(c.Request.Header, p.Redact)}
				o.capture.request.media = c.Request.Header.Get("Content-Type")
				if strings.EqualFold(c.GetHeader("Upgrade"), "websocket") && c.Request.Method == http.MethodGet {
					o.capture.response.omitted = "websocket"
				}
			} else {
				m.bytes.Add(-reserved)
				m.dropped.Add(1)
			}
		}
		// Only publish a fully initialized capture. Never hold the shared
		// queue lock while touching the request, headers or body storage.
		if value, ok := c.Get(common.KeyBodyStorage); ok && value != nil {
			if storage, ok := value.(common.BodyStorage); ok {
				size := storage.Size()
				o.row.RequestBytes = size
				if o.capture != nil {
					o.capture.request.omitted = "limit"
					if size <= int64(o.capture.limit) {
						o.capture.request.omitted = "invalid"
						if reader, err := storage.NewReader(); err == nil {
							data, err := io.ReadAll(io.LimitReader(reader, size))
							_ = reader.Close()
							if err == nil && int64(len(data)) == size {
								o.capture.request.data = data
								o.capture.request.omitted = ""
							}
						}
					}
				}
			}
		} else if c.Request.Body != nil {
			c.Request.Body = &relayTraceReader{ReadCloser: c.Request.Body, o: o}
		}
		m.pendingMu.Lock()
		if len(m.pending) < 4096 {
			m.pending[o] = struct{}{}
		} else {
			o.policy.Enabled = false
			if o.capture != nil {
				m.bytes.Add(-o.capture.reserved)
				o.capture = nil
			}
			m.dropped.Add(1)
		}
		m.pendingMu.Unlock()
	}
	return func() {
		recovered := recover()
		o.mu.Lock()
		defer o.mu.Unlock()
		if o.row.ModelName == "" {
			o.row.ModelName = o.label(common.GetContextKeyString(c, constant.ContextKeyOriginalModel), 191)
		}
		o.row.HTTPStatus = c.Writer.Status()
		if o.capture != nil && o.capture.responseHeaders == nil {
			o.capture.responseHeaders = o.keys.headers(c.Writer.Header(), o.policy.Redact)
		}
		if recovered != nil && !c.Writer.Written() {
			o.row.HTTPStatus = http.StatusInternalServerError
		}
		o.clientDone = true
		o.clientFailed = recovered != nil || o.row.HTTPStatus >= 400 || c.Request.Context().Err() != nil || len(c.Errors) > 0 && !c.Writer.Written()
		if o.running() == nil {
			o.finish(time.Now())
		}
		if recovered != nil {
			panic(recovered)
		}
	}
}

// Responses WebSocket uses a virtual HTTP request per create. Its event
// writer bypasses Gin, so observe only text events routed to this call.
func ObserveResponsesCreate(c *gin.Context, message []byte) {
	if o := observation(c); o != nil {
		o.recordRequest(message)
	}
}
func ObserveResponsesEvent(c *gin.Context, event []byte) {
	if o := observation(c); o != nil {
		h := http.Header{"Content-Type": {"application/x-ndjson"}}
		o.recordResponse(h, http.StatusOK, event)
		o.recordResponse(h, http.StatusOK, []byte("\n"))
	}
}
