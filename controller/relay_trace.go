package controller

import (
	"errors"
	"io"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

func GetChannelActivity(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	report, err := service.CurrentChannelActivity(c.Request.Context())
	if err != nil {
		common.ApiErrorStatus(c, http.StatusServiceUnavailable, common.NewMessage("Please try again later."))
		return
	}
	common.ApiSuccess(c, report)
}

func OpenRelayTraces(c *gin.Context) {
	auth := middleware.RequireSecurityProof(c, service.VerificationOperation{Scope: service.VerificationScopeRelayTraceRead})
	if auth == nil {
		return
	}
	token, expires, err := service.OpenRelayTraceAccess(auth)
	if err != nil {
		common.ApiErrorStatus(c, http.StatusServiceUnavailable, common.NewMessage("Please try again later."))
		return
	}
	common.ApiSuccess(c, gin.H{"access": token, "expires_ms": expires})
}

func CloseRelayTraces(c *gin.Context) {
	identity, _ := middleware.GetSessionAuthIdentity(c)
	err := service.CloseRelayTraceAccess(identity, c.GetHeader(middleware.TraceAccessHeader))
	if errors.Is(err, service.ErrVerificationForbidden) {
		common.ApiErrorStatus(c, http.StatusForbidden, common.NewMessage("Security verification has expired. Please verify again."))
		return
	}
	if err != nil {
		common.ApiErrorStatus(c, http.StatusServiceUnavailable, common.NewMessage("Please try again later."))
		return
	}
	common.ApiSuccess(c, nil)
}

func UpdateRelayTraceSettings(c *gin.Context) {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 2048))
	policy, parseErr := service.ParseRelayTracePolicy(body)
	if err != nil || parseErr != nil || c.ContentType() != "application/json" {
		common.ApiErrorStatus(c, http.StatusBadRequest, common.NewMessage("Invalid parameters"))
		return
	}
	auth := middleware.RequireSecurityProof(c, service.VerificationOperation{Scope: service.VerificationScopeRelayTraceSettings, Context: body})
	if auth == nil {
		return
	}
	err = model.SaveRelayTracePolicy(c.Request.Context(), auth.AuthSessionIdentity, policy)
	if errors.Is(err, model.ErrTracePolicyConflict) {
		common.ApiErrorStatus(c, http.StatusConflict, common.NewMessage("Trace settings changed. Reload and try again."))
		return
	}
	if err != nil {
		common.ApiErrorStatus(c, http.StatusServiceUnavailable, common.NewMessage("Please try again later."))
		return
	}
	service.RefreshRelayTracePolicy()
	policy.Revision++
	common.ApiSuccess(c, policy)
}

var traceRequestID = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)

func ListRelayTraces(c *gin.Context) {
	q := model.RelayTraceSearch{RequestID: c.Query("request_id"), Model: c.Query("model"), Status: c.Query("status")}
	for key, dest := range map[string]*int{"channel_id": &q.ChannelID, "user_id": &q.UserID} {
		raw := c.Query(key)
		if raw == "" {
			continue
		}
		n, err := strconv.Atoi(raw)
		if err != nil || n <= 0 {
			common.ApiErrorStatus(c, http.StatusBadRequest, common.NewMessage("Invalid parameters"))
			return
		}
		*dest = n
	}
	if q.RequestID != "" && !traceRequestID.MatchString(q.RequestID) || !q.SetCursor(c.Query("before")) || q.BeforeID != "" && !traceRequestID.MatchString(q.BeforeID) ||
		len(q.Model) > 191 || strings.ContainsAny(q.Model, "\r\n\x00") || !slices.Contains([]string{"", "running", "success", "failed", "interrupted", "rejected", "cancelled"}, q.Status) {
		common.ApiErrorStatus(c, http.StatusBadRequest, common.NewMessage("Invalid parameters"))
		return
	}
	p, err := model.ReadRelayTracePolicy(c.Request.Context())
	if err != nil {
		common.ApiErrorStatus(c, http.StatusServiceUnavailable, common.NewMessage("Please try again later."))
		return
	}
	rows, err := model.SearchRelayTraces(c.Request.Context(), p, q)
	if err != nil {
		common.ApiErrorStatus(c, http.StatusServiceUnavailable, common.NewMessage("Please try again later."))
		return
	}
	next := ""
	if len(rows) > model.RelayTracePageSize {
		rows = rows[:model.RelayTracePageSize]
		next = rows[len(rows)-1].Cursor()
	}
	common.ApiSuccess(c, gin.H{"items": rows, "before": next, "policy": p})
}

func GetRelayTrace(c *gin.Context) {
	id := c.Param("request_id")
	if !traceRequestID.MatchString(id) {
		common.ApiErrorStatus(c, http.StatusBadRequest, common.NewMessage("Invalid parameters"))
		return
	}
	p, err := model.ReadRelayTracePolicy(c.Request.Context())
	if err != nil {
		common.ApiErrorStatus(c, http.StatusServiceUnavailable, common.NewMessage("Please try again later."))
		return
	}
	row, err := model.FindRelayTrace(c.Request.Context(), p, id)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		common.ApiErrorStatus(c, http.StatusNotFound, common.NewMessage("Request trace not found or expired."))
		return
	}
	if err != nil {
		common.ApiErrorStatus(c, http.StatusServiceUnavailable, common.NewMessage("Please try again later."))
		return
	}
	if err := model.WriteAuditLog(c, model.AuditLog{
		UserId: c.GetInt("id"), Username: c.GetString("username"), ActorRole: c.GetInt("role"),
		Category: model.AuditCategorySecurity, Action: "channel.trace.read", Content: "Viewed request trace " + id, Success: true,
		Other: model.AuditOther{Op: &model.AuditOperation{Action: "channel.trace.read", Params: model.AuditFields{
			"request_id": id, "payload_status": row.PayloadStatus, "redacted": row.Redacted,
		}}},
	}); err != nil {
		common.ApiErrorStatus(c, http.StatusServiceUnavailable, common.NewMessage("Please try again later."))
		return
	}
	common.ApiSuccess(c, row)
}
