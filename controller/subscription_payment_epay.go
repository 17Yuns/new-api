package controller

import (
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/Calcium-Ion/go-epay/epay"
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

func SubscriptionRequestEpay(c *gin.Context) {
	quote, ok := confirmedSubscriptionQuote(c, model.PaymentProviderEpay)
	if !ok {
		return
	}
	userId := quote.UserID
	plan := &quote.Plan
	callBackAddress := service.GetCallbackAddress()
	returnUrl, err := url.Parse(callBackAddress + "/api/subscription/epay/return")
	if err != nil {
		common.ApiErrorT(c, "Callback URL configuration error")
		return
	}
	notifyUrl, err := url.Parse(callBackAddress + "/api/subscription/epay/notify")
	if err != nil {
		common.ApiErrorT(c, "Callback URL configuration error")
		return
	}

	tradeNo := fmt.Sprintf("%s%d", common.GetRandomString(6), time.Now().Unix())
	tradeNo = fmt.Sprintf("SUBUSR%dNO%s", userId, tradeNo)

	client := GetEpayClient()
	if client == nil {
		common.ApiErrorT(c, "Payment information has not been configured by administrator")
		return
	}

	if err := quote.CreateOrder(tradeNo); err != nil {
		common.ApiError(c, err)
		return
	}
	uri, params, err := client.Purchase(&epay.PurchaseArgs{
		Type:           quote.Method,
		ServiceTradeNo: tradeNo,
		Name:           fmt.Sprintf("SUB:%s", plan.Title),
		Money:          quote.Amount().StringFixed(2),
		Device:         epay.PC,
		NotifyUrl:      notifyUrl,
		ReturnUrl:      returnUrl,
	})
	if err != nil {
		_ = model.ExpireSubscriptionOrder(tradeNo, model.PaymentProviderEpay)
		common.ApiErrorT(c, "Failed to start payment")
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "success", "data": params, "url": uri})
}

func settleEpaySubscription(c *gin.Context) string {
	client := GetEpayClient()
	if client == nil || !operation_setting.IsPaymentComplianceConfirmed() {
		return "fail"
	}
	values, err := url.ParseQuery(c.Request.URL.RawQuery)
	if err != nil {
		return "fail"
	}
	if c.Request.Method == http.MethodPost {
		if len(values) > 0 || c.Request.ParseForm() != nil {
			return "fail"
		}
		values = c.Request.PostForm
	}
	params := make(map[string]string, len(values))
	for k, v := range values {
		if len(v) != 1 || k != strings.ToLower(k) {
			return "fail"
		}
		params[k] = v[0]
	}
	verified, err := client.Verify(params)
	if err != nil || !verified.VerifyStatus || params["pid"] == "" || params["pid"] != client.Config.PartnerID {
		return "fail"
	}
	if verified.TradeStatus != epay.StatusTradeSuccess {
		return "pending"
	}
	// Standard Epay settlements are denominated in CNY. Reject conflicting
	// explicit currency fields rather than guessing from the display setting.
	if currency, exists := params["currency"]; exists && !strings.EqualFold(currency, "CNY") {
		return "fail"
	}
	receipt := model.SubscriptionReceipt{Provider: model.PaymentProviderEpay, Method: verified.Type, Merchant: params["pid"], Currency: "CNY",
		Minor: subscriptionPaymentMinor(verified.Money), Transaction: verified.TradeNo, Paid: true}
	LockOrder(verified.ServiceTradeNo)
	defer UnlockOrder(verified.ServiceTradeNo)
	if err := model.CompleteSubscriptionOrder(verified.ServiceTradeNo, receipt); err != nil {
		return "fail"
	}
	return "success"
}

func SubscriptionEpayNotify(c *gin.Context) {
	if settleEpaySubscription(c) == "success" {
		c.String(http.StatusOK, "success")
		return
	}
	c.String(http.StatusOK, "fail")
}

func SubscriptionEpayReturn(c *gin.Context) {
	c.Redirect(http.StatusFound, paymentReturnPath("/wallet?pay="+settleEpaySubscription(c)))
}
