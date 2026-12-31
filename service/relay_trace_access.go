package service

import (
	"bytes"
	"errors"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
)

const relayTraceGrantPurpose = "relay_trace_view"

// A read grant is short-lived server state, tied to one already authenticated
// browser session. The security proof that creates it is consumed exactly once.
func OpenRelayTraceAccess(auth *model.AuthFlowAuthorization) (string, int64, error) {
	if auth == nil || auth.Scope != VerificationScopeRelayTraceRead || auth.ProofID <= 0 {
		return "", 0, ErrVerificationForbidden
	}
	payload, err := common.Marshal(auth)
	if err != nil {
		return "", 0, err
	}
	expires := time.Now().Add(5 * time.Minute)
	token, _, err := model.CreateAuthFlow(model.AuthFlowCreate{
		Purpose: relayTraceGrantPurpose, UserId: auth.UserID, SessionId: auth.SessionID,
		Payload: string(payload), ExpiresAt: expires,
	})
	return token, expires.UnixMilli(), err
}

func CheckRelayTraceAccess(identity AuthIdentity, token string) error {
	if len(token) != 43 || identity.UserID <= 0 || identity.SessionID == "" {
		return ErrVerificationForbidden
	}
	flow, err := model.GetAuthFlow(token, model.AuthFlowMatch{Purpose: relayTraceGrantPurpose, UserId: identity.UserID, SessionId: identity.SessionID})
	if err != nil {
		return ErrVerificationForbidden
	}
	var authorization model.AuthFlowAuthorization
	if common.UnmarshalJsonStr(flow.Payload, &authorization) != nil {
		return ErrVerificationForbidden
	}
	// An evicted or stale cache entry must not extend access after revocation.
	session, err := model.GetUserSessionBySID(identity.SessionID)
	if err != nil || session.UserID != identity.UserID || session.Status != model.UserSessionStatusActive || session.RevokedAt != 0 ||
		session.ExpiresAt <= time.Now().Unix() || session.Version != identity.SessionVersion || session.UserAuthVersion != identity.UserAuthVersion {
		return ErrVerificationForbidden
	}
	return ValidateFlowAuthorization(identity, VerificationOperation{Scope: VerificationScopeRelayTraceRead}, &authorization)
}

func CloseRelayTraceAccess(identity AuthIdentity, token string) error {
	if len(token) != 43 || identity.UserID <= 0 || identity.SessionID == "" {
		return ErrVerificationForbidden
	}
	_, err := model.ConsumeAuthFlow(token, model.AuthFlowMatch{Purpose: relayTraceGrantPurpose, UserId: identity.UserID, SessionId: identity.SessionID})
	if errors.Is(err, model.ErrAuthFlowExpired) || errors.Is(err, model.ErrAuthFlowConsumed) {
		return nil
	}
	if errors.Is(err, model.ErrAuthFlowInvalid) {
		return ErrVerificationForbidden
	}
	return err
}

// Decode the same six mandatory fields at proof issuance and policy update.
// Missing or null booleans must never turn redaction off.
func ParseRelayTracePolicy(raw []byte) (model.RelayTracePolicy, error) {
	var fields map[string]common.RawMessage
	var policy model.RelayTracePolicy
	// Only a flat object of booleans and integers is permitted. Counting
	// the separators also rejects duplicate keys collapsed by JSON decoders.
	if len(raw) > 2048 || bytes.Count(raw, []byte(":")) != 6 || common.Unmarshal(raw, &fields) != nil || len(fields) != 6 {
		return policy, ErrVerificationContextInvalid
	}
	for _, key := range []string{"enabled", "capture", "redact", "revision", "retention_hours", "body_kib"} {
		if len(fields[key]) == 0 || string(fields[key]) == "null" {
			return policy, ErrVerificationContextInvalid
		}
	}
	if common.Unmarshal(raw, &policy) != nil || !policy.Valid() {
		return policy, ErrVerificationContextInvalid
	}
	return policy, nil
}
