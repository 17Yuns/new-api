package controller

import (
	"net/http"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/thanhpk/randstr"
)

func SubscriptionRequestCreemPay(c *gin.Context) {
	quote, ok := confirmedSubscriptionQuote(c, model.PaymentProviderCreem)
	if !ok {
		return
	}
	userId := quote.UserID
	user, err := model.GetUserById(userId, false)
	if err != nil || user == nil {
		common.ApiErrorT(c, "User does not exist")
		return
	}
	plan := &quote.Plan
	reference := "sub-creem-ref-" + randstr.String(6)
	referenceId := "sub_ref_" + common.Sha1([]byte(reference+time.Now().String()+user.Username))

	if err := quote.CreateOrder(referenceId); err != nil {
		common.ApiError(c, err)
		return
	}
	product := &CreemProduct{
		ProductId: plan.CreemProductId,
		Name:      plan.Title,
		Price:     quote.Amount().InexactFloat64(),
		Currency:  quote.Currency,
		Quota:     0,
	}

	checkoutUrl, err := genCreemLink(c.Request.Context(), referenceId, product, user.Email, user.Username)
	if err != nil {
		_ = model.FailSubscriptionOrder(referenceId, model.PaymentProviderCreem)
		logger.LogError(c.Request.Context(), common.LogText("Creem failed to create subscription payment link trade_no=%s product_id=%s error=%q", referenceId, product.ProductId, err.Error()))
		paymentError(c, common.NewMessage("Failed to start payment"))
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "success",
		"data": gin.H{
			"checkout_url": checkoutUrl,
			"order_id":     referenceId,
		},
	})
}
