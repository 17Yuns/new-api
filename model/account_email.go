package model

import (
	"errors"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	AuthFlowPurposeRegistration  = "registration_email"
	AuthFlowPurposePasswordReset = "password_reset"
	maxAccountEmailAttempts      = 5
)

type accountEmailState struct {
	Hash           string `json:"hash"`
	AuthVersion    int64  `json:"auth_version,omitempty"`
	FailedAttempts int    `json:"failed_attempts,omitempty"`
}

// AccountEmailCode represents one issuance. The shared primary database
// keeps only the purpose-specific mailbox HMAC and a salted verifier.
type AccountEmailCode struct {
	flow  AuthFlow
	state accountEmailState
}

func accountEmailKey(email, purpose string) string {
	return authFlowTokenHash("account-email:" + purpose + ":" + NormalizeEmail(email))
}

// IssueAccountEmailCode atomically replaces the previous generation. Reset
// links also become stale on a credential change or mailbox reassignment.
func IssueAccountEmailCode(email, code, purpose string, user *User) (*AccountEmailCode, error) {
	email = NormalizeEmail(email)
	if email == "" || code == "" || (purpose != AuthFlowPurposeRegistration && purpose != AuthFlowPurposePasswordReset) {
		return nil, ErrAuthFlowInvalid
	}
	record := &AccountEmailCode{}
	if purpose == AuthFlowPurposePasswordReset {
		if user == nil || user.Id <= 0 || user.AuthVersion <= 0 || email != NormalizeEmail(user.Email) {
			return nil, ErrAuthFlowInvalid
		}
		record.flow.UserId = user.Id
		record.state.AuthVersion = user.AuthVersion
	}
	hash, err := common.Password2Hash(code)
	if err != nil {
		return nil, err
	}
	record.state.Hash = hash
	payload, err := common.Marshal(record.state)
	if err != nil {
		return nil, err
	}
	now := time.Now()
	flow := &record.flow
	flow.TokenHash = accountEmailKey(email, purpose)
	flow.Purpose = purpose
	flow.CreatedAt = now
	flow.ExpiresAt = now.Add(time.Duration(common.VerificationValidMinutes) * time.Minute)
	flow.Payload = string(payload)
	err = DB.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "token_hash"}},
		DoUpdates: clause.AssignmentColumns([]string{"user_id", "payload", "created_at", "expires_at", "consumed_at"}),
	}).Create(flow).Error
	if err != nil {
		return nil, err
	}
	return record, nil
}

// VerifyAccountEmailCode permits a registration to check username availability
// before consuming the code. A losing attempt must re-read the counter.
func VerifyAccountEmailCode(email, code, purpose string) (*AccountEmailCode, error) {
	if code == "" || len(code) > 72 || (purpose != AuthFlowPurposeRegistration && purpose != AuthFlowPurposePasswordReset) {
		return nil, ErrAuthFlowInvalid
	}
	key := accountEmailKey(email, purpose)
	var checkedHash string
	var matched bool
	for range maxAccountEmailAttempts {
		var record AccountEmailCode
		err := DB.Where("token_hash = ? AND purpose = ? AND consumed_at IS NULL AND expires_at > ?", key, purpose, time.Now()).Take(&record.flow).Error
		if err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return nil, ErrAuthFlowInvalid
			}
			return nil, err
		}
		state := &record.state
		if common.UnmarshalJsonStr(record.flow.Payload, state) != nil || state.Hash == "" || state.FailedAttempts >= maxAccountEmailAttempts {
			return nil, ErrAuthFlowInvalid
		}
		if checkedHash == "" {
			checkedHash = state.Hash
			matched = common.ValidatePasswordAndHash(code, state.Hash)
		} else if checkedHash != state.Hash {
			return nil, ErrAuthFlowInvalid
		}
		if matched {
			return &record, nil
		}
		state.FailedAttempts++
		next, err := common.Marshal(state)
		if err != nil {
			return nil, err
		}
		result := record.active(DB).Update("payload", string(next))
		if result.Error != nil {
			return nil, result.Error
		}
		if result.RowsAffected == 1 {
			return nil, ErrAuthFlowInvalid
		}
	}
	return nil, ErrAuthFlowInvalid
}

func (record *AccountEmailCode) active(tx *gorm.DB) *gorm.DB {
	return tx.Model(&AuthFlow{}).Where("token_hash = ? AND purpose = ? AND payload = ? AND consumed_at IS NULL AND expires_at > ?",
		record.flow.TokenHash, record.flow.Purpose, record.flow.Payload, time.Now())
}

// Consume only the exact verified generation, including the failure counter.
func (record *AccountEmailCode) Consume() error {
	return record.consume(DB)
}

func (record *AccountEmailCode) consume(tx *gorm.DB) error {
	if record == nil || record.flow.TokenHash == "" {
		return ErrAuthFlowInvalid
	}
	result := record.active(tx).Updates(map[string]any{"consumed_at": time.Now(), "payload": ""})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return ErrAuthFlowInvalid
	}
	return nil
}

// Revoke is used after a mail transport failure. A simultaneous invalid
// attempt can change the counter, but must not prevent revocation. A new
// issuance always has a new salted hash, even for the same short code.
func (record *AccountEmailCode) Revoke() error {
	current := *record
	for range maxAccountEmailAttempts + 1 {
		err := current.Consume()
		if !errors.Is(err, ErrAuthFlowInvalid) {
			return err
		}
		var flow AuthFlow
		err = DB.Where("token_hash = ? AND consumed_at IS NULL AND expires_at > ?", record.flow.TokenHash, time.Now()).Take(&flow).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil
		}
		if err != nil {
			return err
		}
		var state accountEmailState
		if err := common.UnmarshalJsonStr(flow.Payload, &state); err != nil {
			return err
		}
		if state.Hash != record.state.Hash {
			return nil
		}
		current.flow = flow
	}
	return ErrAuthFlowInvalid
}

func ResetPasswordWithEmailCode(email, code, password string) (*User, error) {
	record, err := VerifyAccountEmailCode(email, code, AuthFlowPurposePasswordReset)
	if err != nil {
		return nil, err
	}
	return resetUserPasswordByEmail(email, password, record)
}
