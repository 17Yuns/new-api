package common

import (
	"crypto/rand"
	"encoding/hex"
)

const VerificationValidMinutes = 10

func GenerateVerificationCode(length int) string {
	var random [16]byte
	rand.Read(random[:])
	code := hex.EncodeToString(random[:])
	if length <= 0 || length >= len(code) {
		return code
	}
	return code[:length]
}
