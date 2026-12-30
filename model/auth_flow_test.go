package model

import (
	"errors"
	"github.com/QuantumNous/new-api/common"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestAuthFlowIsBoundAndConsumedOnce(t *testing.T) {
	truncateTables(t)

	token, created, err := CreateAuthFlow(AuthFlowCreate{
		Purpose:   AuthFlowPurposeOAuth,
		Provider:  "github",
		Intent:    AuthFlowIntentBind,
		UserId:    42,
		SessionId: "session-a",
		Payload:   `{"affiliate_code":"invite"}`,
		ExpiresAt: time.Now().Add(time.Minute),
	})
	require.NoError(t, err)
	require.NotEmpty(t, token)
	assert.NotEqual(t, token, created.TokenHash)

	_, err = ConsumeAuthFlow(token, AuthFlowMatch{
		Purpose:   AuthFlowPurposeOAuth,
		Provider:  "github",
		Intent:    AuthFlowIntentBind,
		UserId:    99,
		SessionId: "session-a",
	})
	assert.ErrorIs(t, err, ErrAuthFlowInvalid)

	peeked, err := GetAuthFlow(token, AuthFlowMatch{Purpose: AuthFlowPurposeOAuth, Provider: "github"})
	require.NoError(t, err)
	assert.Nil(t, peeked.ConsumedAt)

	consumed, err := ConsumeAuthFlow(token, AuthFlowMatch{
		Purpose:   AuthFlowPurposeOAuth,
		Provider:  "github",
		Intent:    AuthFlowIntentBind,
		UserId:    42,
		SessionId: "session-a",
	})
	require.NoError(t, err)
	require.NotNil(t, consumed.ConsumedAt)

	_, err = ConsumeAuthFlow(token, AuthFlowMatch{Purpose: AuthFlowPurposeOAuth})
	assert.ErrorIs(t, err, ErrAuthFlowConsumed)
}

func TestAuthFlowExpiryIsEnforced(t *testing.T) {
	truncateTables(t)

	token, flow, err := CreateAuthFlow(AuthFlowCreate{
		Purpose:   AuthFlowPurposeTwoFALogin,
		UserId:    7,
		ExpiresAt: time.Now().Add(time.Minute),
	})
	require.NoError(t, err)
	require.NoError(t, DB.Model(&AuthFlow{}).Where("id = ?", flow.Id).Update("expires_at", time.Now().Add(-time.Second)).Error)

	_, err = GetAuthFlow(token, AuthFlowMatch{Purpose: AuthFlowPurposeTwoFALogin})
	assert.True(t, errors.Is(err, ErrAuthFlowExpired))
	_, err = ConsumeAuthFlow(token, AuthFlowMatch{Purpose: AuthFlowPurposeTwoFALogin})
	assert.True(t, errors.Is(err, ErrAuthFlowExpired))
}

func TestExternalAuthAssertionCanOnlyBeClaimedOnce(t *testing.T) {
	truncateTables(t)
	expiresAt := time.Now().Add(time.Minute)

	require.NoError(t, ClaimExternalAuthAssertion(AuthFlowPurposeTelegramAssertion, "signed-assertion", expiresAt))
	err := ClaimExternalAuthAssertion(AuthFlowPurposeTelegramAssertion, "signed-assertion", expiresAt)
	assert.ErrorIs(t, err, ErrAuthFlowConsumed)

	require.NoError(t, ClaimExternalAuthAssertion(AuthFlowPurposeTelegramAssertion, "different-assertion", expiresAt))
}

func TestConsumeAuthFlowWithActionRollsBackTogether(t *testing.T) {
	truncateTables(t)
	token, _, err := CreateAuthFlow(AuthFlowCreate{
		Purpose:   AuthFlowPurposeTelegramBind,
		UserId:    42,
		SessionId: "session-a",
		ExpiresAt: time.Now().Add(time.Minute),
	})
	require.NoError(t, err)
	actionErr := errors.New("binding failed")

	_, err = ConsumeAuthFlowWithAction(token, AuthFlowMatch{
		Purpose: AuthFlowPurposeTelegramBind, UserId: 42, SessionId: "session-a",
	}, func(tx *gorm.DB, _ *AuthFlow) error {
		if err := ClaimExternalAuthAssertionWithTx(tx, AuthFlowPurposeTelegramAssertion, "assertion-a", time.Now().Add(time.Minute)); err != nil {
			return err
		}
		return actionErr
	})
	assert.ErrorIs(t, err, actionErr)

	flow, err := GetAuthFlow(token, AuthFlowMatch{Purpose: AuthFlowPurposeTelegramBind})
	require.NoError(t, err)
	assert.Nil(t, flow.ConsumedAt)
	require.NoError(t, ClaimExternalAuthAssertion(AuthFlowPurposeTelegramAssertion, "assertion-a", time.Now().Add(time.Minute)))
}

func TestSharedAccountEmailCodes(t *testing.T) {
	truncateTables(t)
	const email = "sample@example.org"
	const purpose = AuthFlowPurposeRegistration
	old, err := IssueAccountEmailCode(email, "89bfe4", purpose, nil)
	require.NoError(t, err)
	assert.NotContains(t, old.flow.Payload, "89bfe4")
	assert.NotContains(t, old.flow.Payload, email)
	_, err = VerifyAccountEmailCode(email, "89bfe4", AuthFlowPurposePasswordReset)
	assert.ErrorIs(t, err, ErrAuthFlowInvalid)
	_, err = IssueAccountEmailCode(email, "12d3f4", purpose, nil)
	require.NoError(t, err)
	require.ErrorIs(t, old.Consume(), ErrAuthFlowInvalid)
	require.NoError(t, old.Revoke())
	_, err = VerifyAccountEmailCode(email, "89bfe4", purpose)
	require.ErrorIs(t, err, ErrAuthFlowInvalid)
	first, err := VerifyAccountEmailCode(" Sample@example.org ", "12d3f4", purpose)
	require.NoError(t, err)
	second, err := VerifyAccountEmailCode(email, "12d3f4", purpose)
	require.NoError(t, err)
	var claims atomic.Int32
	var wg sync.WaitGroup
	for _, claim := range []*AccountEmailCode{first, second} {
		wg.Go(func() {
			if claimErr := claim.Consume(); claimErr == nil {
				claims.Add(1)
			} else {
				assert.ErrorIs(t, claimErr, ErrAuthFlowInvalid)
			}
		})
	}
	wg.Wait()
	assert.Equal(t, int32(1), claims.Load())
	_, err = VerifyAccountEmailCode(email, "12d3f4", purpose)
	require.ErrorIs(t, err, ErrAuthFlowInvalid)
	_, err = IssueAccountEmailCode(email, "a1af1b", purpose, nil)
	require.NoError(t, err)
	for range maxAccountEmailAttempts {
		_, err = VerifyAccountEmailCode(email, "000000", purpose)
		require.ErrorIs(t, err, ErrAuthFlowInvalid)
	}
	_, err = VerifyAccountEmailCode(email, "a1af1b", purpose)
	assert.ErrorIs(t, err, ErrAuthFlowInvalid)
	owner := User{Username: "prior-owner", Email: email, Status: common.UserStatusEnabled, AuthVersion: 1, AffCode: "former"}
	require.NoError(t, DB.Create(&owner).Error)
	reset := common.GenerateVerificationCode(0)
	_, err = IssueAccountEmailCode(email, reset, AuthFlowPurposePasswordReset, &owner)
	require.NoError(t, err)
	require.NoError(t, DB.Model(&owner).Update("auth_version", 2).Error)
	_, err = ResetPasswordWithEmailCode(email, reset, "test-password")
	require.ErrorIs(t, err, ErrAuthFlowInvalid)
	require.NoError(t, DB.First(&owner, owner.Id).Error)
	assert.Empty(t, owner.Password)
}
