package controller

import (
	"net/http"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/stripe/stripe-go/v81"
)

func SubscriptionRequestStripePay(c *gin.Context) {
	quote, ok := confirmedSubscriptionQuote(c, model.PaymentProviderStripe)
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
	mode := stripe.CheckoutSessionModePayment
	if quote.Recurring {
		mode = stripe.CheckoutSessionModeSubscription
	}
	params := &stripe.CheckoutSessionParams{
		Currency:   stripe.String(strings.ToLower(quote.Currency)),
		Metadata:   map[string]string{"subscription_price": quote.Product},
		SuccessURL: stripe.String(paymentReturnPath("/wallet")),
		CancelURL:  stripe.String(paymentReturnPath("/wallet")),
		LineItems: []*stripe.CheckoutSessionLineItemParams{
			{
				Price:    stripe.String(plan.StripePriceId),
				Quantity: stripe.Int64(1),
			},
		},
		Mode: stripe.String(string(mode)),
	}
	params.Context = c.Request.Context()
	checkout, err := createStripeCheckoutSession(params, user.StripeCustomer, user.Email)
	if err != nil {
		logger.LogError(c.Request.Context(), common.LogText("Stripe failed to create subscription payment link user_id=%d plan_id=%d error=%q", userId, plan.Id, err.Error()))
		paymentError(c, common.NewMessage("Failed to start payment"))
		return
	}

	if checkout.Status != stripe.CheckoutSessionStatusOpen || checkout.Mode != mode ||
		checkout.AmountTotal != quote.Minor || !strings.EqualFold(string(checkout.Currency), quote.Currency) {
		err = common.NewMessage("Cannot verify the subscription product or price")
	} else {
		err = quote.CreateOrder(stripeTradeNo(checkout.ID))
	}
	if err != nil {
		if expireErr := expireStripeCheckout(c.Request.Context(), checkout); expireErr != nil {
			logger.LogError(c.Request.Context(), common.LogText("Stripe failed to create subscription payment link user_id=%d plan_id=%d error=%q", userId, plan.Id, expireErr.Error()))
		}
		common.ApiError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"message": "success",
		"data": gin.H{
			"pay_link": checkout.URL,
		},
	})
}
