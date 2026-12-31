package model

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/sha256"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// Keep trace controls separate from general options. Updating them requires a
// fresh proof bound to every field, including the previous revision.
type RelayTracePolicy struct {
	ID             int   `json:"-" gorm:"primaryKey;autoIncrement:false"`
	Revision       int64 `json:"revision" gorm:"not null"`
	RawSince       int64 `json:"-" gorm:"not null"`
	Enabled        bool  `json:"enabled" gorm:"not null"`
	Capture        bool  `json:"capture" gorm:"not null"`
	Redact         bool  `json:"redact" gorm:"not null"`
	RetentionHours int   `json:"retention_hours" gorm:"not null"`
	BodyKiB        int   `json:"body_kib" gorm:"not null"`
}

func (p RelayTracePolicy) Valid() bool {
	return p.Revision >= 0 && p.Revision < 1<<53-1 && p.RetentionHours >= 1 && p.RetentionHours <= 24*30 && p.BodyKiB >= 1 && p.BodyKiB <= 256
}

func (p RelayTracePolicy) AllowsOriginal(revision int64) bool {
	return p.Enabled && p.Capture && !p.Redact && p.RawSince > 0 && p.RawSince <= revision && revision <= p.Revision
}

func ReadRelayTracePolicy(ctx context.Context) (RelayTracePolicy, error) {
	return readRelayTracePolicy(DB.WithContext(ctx))
}

func readRelayTracePolicy(db *gorm.DB) (RelayTracePolicy, error) {
	var policy RelayTracePolicy
	result := db.Where("id = ?", 1).Limit(1).Find(&policy)
	if result.Error != nil {
		return RelayTracePolicy{}, result.Error
	}
	if result.RowsAffected == 0 {
		return RelayTracePolicy{ID: 1, Enabled: true, Capture: true, Redact: true, RetentionHours: 24, BodyKiB: 64}, nil
	}
	if !policy.Valid() || policy.Enabled && policy.Capture && !policy.Redact && !policy.AllowsOriginal(policy.Revision) {
		return RelayTracePolicy{}, errors.New("invalid trace policy")
	}
	return policy, nil
}

var ErrTracePolicyConflict = errors.New("trace policy revision conflict")

func SaveRelayTracePolicy(ctx context.Context, identity AuthSessionIdentity, policy RelayTracePolicy) error {
	if !policy.Valid() {
		return errors.New("invalid trace policy")
	}
	if _, pat := ParseAccessTokenSessionID(identity.SessionID); pat {
		return ErrUserSessionInactive
	}
	policy.ID = 1
	policy.RawSince = 0
	return DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := ValidateAuthSessionWithTx(tx, identity); err != nil {
			return err
		}
		var root User
		if err := tx.Select("role").First(&root, identity.UserID).Error; err != nil {
			return err
		}
		if root.Role != common.RoleRootUser {
			return ErrUserSessionInactive
		}
		previous, err := readRelayTracePolicy(lockForUpdate(tx))
		if err != nil {
			return err
		}
		if previous.Revision != policy.Revision {
			return ErrTracePolicyConflict
		}
		policy.Revision++
		if policy.Enabled && policy.Capture && !policy.Redact {
			// A new opt-in must never reopen old originals. Editing limits
			// during the same uninterrupted opt-in keeps the same boundary.
			policy.RawSince = policy.Revision
			if previous.AllowsOriginal(previous.Revision) {
				policy.RawSince = previous.RawSince
			}
		}
		var result *gorm.DB
		if policy.Revision == 1 {
			result = tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&policy)
		} else {
			result = tx.Model(&RelayTracePolicy{}).Where("id = ? AND revision = ?", 1, policy.Revision-1).Select("*").Omit("id").Updates(&policy)
		}
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrTracePolicyConflict
		}
		return nil
	})
}

type RelayAttempt struct {
	Number         int    `json:"number"`
	ChannelID      int    `json:"channel_id"`
	ChannelName    string `json:"channel_name"`
	Provider       string `json:"provider"`
	Host           string `json:"host,omitempty"`
	Model          string `json:"model,omitempty"`
	StartedMS      int64  `json:"started_ms"`
	DurationMS     int64  `json:"duration_ms"`
	Status         string `json:"status"`
	HTTPStatus     int    `json:"http_status,omitempty"`
	UpstreamStatus int    `json:"upstream_status,omitempty"`
}

type RelayTracePayload struct {
	RequestHeaders  http.Header `json:"request_headers"`
	ResponseHeaders http.Header `json:"response_headers"`
	RequestBody     string      `json:"request_body"`
	ResponseBody    string      `json:"response_body"`
	RequestOmitted  string      `json:"request_omitted,omitempty"`
	ResponseOmitted string      `json:"response_omitted,omitempty"`
}

// Only the main DB holds traces. Never copy these rows to consume logs or
// ClickHouse, where user-facing searches and exports also run.
type RelayTrace struct {
	RequestID     string             `json:"request_id" gorm:"type:varchar(64);primaryKey;index:idx_trace_user_request,priority:3;index:idx_trace_time_request,priority:2"`
	UserID        int                `json:"user_id" gorm:"index:idx_trace_user_request,priority:1"`
	TokenID       int                `json:"token_id"`
	ModelName     string             `json:"model" gorm:"type:varchar(191)"`
	Route         string             `json:"route" gorm:"type:varchar(255)"`
	StartedMS     int64              `json:"started_ms" gorm:"index:idx_trace_user_request,priority:2;index:idx_trace_time_request,priority:1"`
	UpdatedMS     int64              `json:"updated_ms"`
	FinishedMS    int64              `json:"finished_ms"`
	FirstByteMS   int64              `json:"first_byte_ms"`
	HTTPStatus    int                `json:"http_status"`
	Status        string             `json:"status" gorm:"type:varchar(16);index"`
	IsStream      bool               `json:"stream"`
	RequestBytes  int64              `json:"request_bytes"`
	ResponseBytes int64              `json:"response_bytes"`
	RouteData     string             `json:"-" gorm:"type:text"`
	Attempts      []RelayAttempt     `json:"attempts" gorm:"-"`
	Redacted      bool               `json:"redacted"`
	Revision      int64              `json:"-"`
	Encrypted     []byte             `json:"-" gorm:"size:16777215"`
	Payload       *RelayTracePayload `json:"payload,omitempty" gorm:"-"`
	PayloadStatus string             `json:"payload_status,omitempty" gorm:"-"`
}

const RelayTraceStaleAfter = 20 * time.Second

func (r *RelayTrace) payloadCipher() (cipher.AEAD, []byte, error) {
	if common.CryptoSecret == "" {
		return nil, nil, errors.New("trace encryption unavailable")
	}
	key := sha256.Sum256([]byte("new-api/relay-trace/v1/" + common.CryptoSecret))
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return nil, nil, err
	}
	aead, err := cipher.NewGCMWithRandomNonce(block)
	aad := []byte(fmt.Sprintf("trace/v1/%s/%d/%d/%t/%d", r.RequestID, r.UserID, r.StartedMS, r.Redacted, r.Revision))
	return aead, aad, err
}

func (r *RelayTrace) SealPayload(payload *RelayTracePayload) error {
	aead, aad, err := r.payloadCipher()
	if err != nil {
		return err
	}
	raw, err := common.Marshal(payload)
	if err != nil {
		return err
	}
	r.Encrypted = aead.Seal(nil, nil, raw, aad)
	return nil
}

func (r *RelayTrace) openPayload(policy RelayTracePolicy) {
	if len(r.Encrypted) == 0 {
		r.PayloadStatus = "disabled"
		return
	}
	if !policy.Enabled || !policy.Capture || !r.Redacted && !policy.AllowsOriginal(r.Revision) {
		r.PayloadStatus = "restricted"
		return
	}
	r.PayloadStatus = "unavailable"
	aead, aad, err := r.payloadCipher()
	if err != nil {
		return
	}
	raw, err := aead.Open(nil, nil, r.Encrypted, aad)
	if err != nil {
		return
	}
	var payload RelayTracePayload
	if common.Unmarshal(raw, &payload) != nil {
		return
	}
	r.Payload = &payload
	r.PayloadStatus = "available"
}

// RelayTraceChannel makes filtering all attempts (including retries) an
// indexed lookup. A request can visit the same channel multiple times.
type RelayTraceChannel struct {
	TraceID   string `gorm:"type:varchar(64);primaryKey;index:idx_trace_channel_time,priority:3"`
	ChannelID int    `gorm:"primaryKey;autoIncrement:false;index:idx_trace_channel_time,priority:1"`
	StartMS   int64  `gorm:"index:idx_trace_channel_time,priority:2"`
}

func StoreRelayTraces(ctx context.Context, rows []RelayTrace) error {
	if len(rows) == 0 {
		return nil
	}
	return DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		// An asynchronous writer can lag behind a policy update on another
		// node. Serialize publication with policy changes and fail closed.
		p, err := readRelayTracePolicy(lockForUpdate(tx))
		if err != nil || !p.Enabled {
			return err
		}
		channels := make([]RelayTraceChannel, 0, len(rows))
		for i := range rows {
			row := &rows[i]
			if !p.Capture || !row.Redacted && !p.AllowsOriginal(row.Revision) {
				row.Encrypted = nil
			}
			for _, attempt := range row.Attempts {
				channels = append(channels, RelayTraceChannel{TraceID: row.RequestID, ChannelID: attempt.ChannelID, StartMS: row.StartedMS})
			}
		}
		if err := tx.Clauses(clause.OnConflict{
			Columns: []clause.Column{{Name: "request_id"}}, UpdateAll: true,
		}).Create(&rows).Error; err != nil || len(channels) == 0 {
			return err
		}
		return tx.Clauses(clause.OnConflict{DoNothing: true}).CreateInBatches(&channels, 150).Error
	})
}

type RelayTraceSearch struct {
	RequestID string
	BeforeID  string
	BeforeMS  int64
	UserID    int
	ChannelID int
	Model     string
	Status    string
}

func (q *RelayTraceSearch) SetCursor(cursor string) bool {
	if cursor == "" {
		return true
	}
	ms, id, ok := strings.Cut(cursor, ":")
	start, err := strconv.ParseInt(ms, 10, 64)
	if !ok || err != nil || start <= 0 || id == "" {
		return false
	}
	q.BeforeMS, q.BeforeID = start, id
	return true
}

func (r RelayTrace) Cursor() string {
	return strconv.FormatInt(r.StartedMS, 10) + ":" + r.RequestID
}

func (p RelayTracePolicy) cutoff(now time.Time) int64 {
	return now.Add(-time.Duration(p.RetentionHours) * time.Hour).UnixMilli()
}

func (r *RelayTrace) loadAttempts(now time.Time) error {
	if err := common.UnmarshalJsonStr(r.RouteData, &r.Attempts); err != nil {
		return err
	}
	if r.Status == "running" && r.UpdatedMS < now.Add(-RelayTraceStaleAfter).UnixMilli() {
		r.Status = "interrupted"
		for i := range r.Attempts {
			if r.Attempts[i].Status == "running" {
				r.Attempts[i].Status = "interrupted"
			}
		}
	}
	return nil
}

const RelayTracePageSize = 25

func SearchRelayTraces(ctx context.Context, p RelayTracePolicy, q RelayTraceSearch) ([]RelayTrace, error) {
	now := time.Now()
	db := DB.WithContext(ctx).Omit("encrypted").Where("started_ms >= ?", p.cutoff(now))
	if q.RequestID != "" {
		db = db.Where("request_id = ?", q.RequestID)
	}
	if q.BeforeID != "" {
		db = db.Where("started_ms < ? OR (started_ms = ? AND request_id < ?)", q.BeforeMS, q.BeforeMS, q.BeforeID)
	}
	if q.UserID != 0 {
		db = db.Where("user_id = ?", q.UserID)
	}
	order := "started_ms DESC, request_id DESC"
	if q.ChannelID != 0 {
		db = db.Joins("JOIN relay_trace_channels ON relay_trace_channels.trace_id = relay_traces.request_id").
			Where("relay_trace_channels.channel_id = ? AND relay_trace_channels.start_ms >= ?", q.ChannelID, p.cutoff(now))
		order = "relay_trace_channels.start_ms DESC, relay_trace_channels.trace_id DESC"
	}
	if q.Model != "" {
		db = db.Where("model_name = ?", q.Model)
	}
	stale := now.Add(-RelayTraceStaleAfter).UnixMilli()
	switch q.Status {
	case "running":
		db = db.Where("status = ? AND updated_ms >= ?", "running", stale)
	case "interrupted":
		db = db.Where("status = ? AND updated_ms < ?", "running", stale)
	case "":
	default:
		db = db.Where("status = ?", q.Status)
	}
	rows := make([]RelayTrace, 0, RelayTracePageSize+1)
	if err := db.Order(order).Limit(RelayTracePageSize + 1).Find(&rows).Error; err != nil {
		return nil, err
	}
	for i := range rows {
		if err := rows[i].loadAttempts(now); err != nil {
			return nil, err
		}
	}
	return rows, nil
}

func FindRelayTrace(ctx context.Context, p RelayTracePolicy, id string) (*RelayTrace, error) {
	var row RelayTrace
	now := time.Now()
	err := DB.WithContext(ctx).Where("request_id = ? AND started_ms >= ?", id, p.cutoff(now)).Take(&row).Error
	if err != nil {
		return nil, err
	}
	if row.RequestID != id {
		return nil, gorm.ErrRecordNotFound
	}
	if err := row.loadAttempts(now); err != nil {
		return nil, err
	}
	row.openPayload(p)
	return &row, nil
}

// A small heartbeat per active worker lets each dashboard see all gateway
// instances even without Redis. It contains aggregate counters only.
type ChannelActivitySnapshot struct {
	Worker   string `gorm:"type:varchar(40);primaryKey"`
	SeenMS   int64  `gorm:"index"`
	Counters []byte `gorm:"size:16777215"`
}

func SaveChannelActivity(ctx context.Context, snapshot ChannelActivitySnapshot) error {
	return DB.WithContext(ctx).Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "worker"}}, UpdateAll: true}).Create(&snapshot).Error
}

func OtherChannelActivity(ctx context.Context, worker string, now time.Time) ([]ChannelActivitySnapshot, error) {
	var snapshots []ChannelActivitySnapshot
	err := DB.WithContext(ctx).Where("worker <> ? AND seen_ms >= ?", worker, now.Add(-5*time.Second).UnixMilli()).Find(&snapshots).Error
	return snapshots, err
}

func CleanupRelayTraces(ctx context.Context, p RelayTracePolicy, now time.Time) error {
	if err := DB.WithContext(ctx).Where("seen_ms < ?", now.Add(-time.Minute).UnixMilli()).Delete(&ChannelActivitySnapshot{}).Error; err != nil {
		return err
	}
	cutoff := p.cutoff(now)
	for {
		var ids []string
		if err := DB.WithContext(ctx).Model(&RelayTrace{}).Where("started_ms < ?", cutoff).Limit(250).Pluck("request_id", &ids).Error; err != nil {
			return err
		}
		if len(ids) == 0 {
			return nil
		}
		if err := DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
			if err := tx.Where("trace_id IN ? AND start_ms < ?", ids, cutoff).Delete(&RelayTraceChannel{}).Error; err != nil {
				return err
			}
			return tx.Where("request_id IN ? AND started_ms < ?", ids, cutoff).Delete(&RelayTrace{}).Error
		}); err != nil {
			return err
		}
		if len(ids) < 250 {
			return nil
		}
	}
}
