package middleware

import (
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
)

// RelayObservation is mounted after authentication on submission routes only.
func RelayObservation(c *gin.Context) {
	defer service.BeginRelayObservation(c)()
	c.Next()
}
