package controller

import (
	"bytes"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/base64"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/Calcium-Ion/go-epay/epay"
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/stripe/stripe-go/v81"
	"github.com/stripe/stripe-go/v81/webhook"
)

func confirmPaymentComplianceForTest(t *testing.T) {
	t.Helper()
	paymentSetting := operation_setting.GetPaymentSetting()
	originalConfirmed := paymentSetting.ComplianceConfirmed
	originalTermsVersion := paymentSetting.ComplianceTermsVersion
	t.Cleanup(func() {
		paymentSetting.ComplianceConfirmed = originalConfirmed
		paymentSetting.ComplianceTermsVersion = originalTermsVersion
	})
	paymentSetting.ComplianceConfirmed = true
	paymentSetting.ComplianceTermsVersion = operation_setting.CurrentComplianceTermsVersion
}

func TestStripeWebhookForSubscriptionOnlySite(t *testing.T) {
	confirmPaymentComplianceForTest(t)
	originalAPISecret := setting.StripeApiSecret
	originalWebhookSecret := setting.StripeWebhookSecret
	originalPriceID := setting.StripePriceId
	t.Cleanup(func() {
		setting.StripeApiSecret = originalAPISecret
		setting.StripeWebhookSecret = originalWebhookSecret
		setting.StripePriceId = originalPriceID
	})

	setting.StripeWebhookSecret = ""
	setting.StripeApiSecret = "sk_test_123"
	setting.StripePriceId = "price_123"
	require.False(t, isStripeWebhookEnabled())

	setting.StripeWebhookSecret = "whsec_test"
	require.True(t, isStripeWebhookEnabled())

	setting.StripePriceId = ""
	require.False(t, isStripeTopUpEnabled())
	require.True(t, isStripeWebhookEnabled())
	setting.StripeApiSecret = ""
	require.False(t, isStripeWebhookEnabled())
}

func TestCreemWebhookForSubscriptionOnlySite(t *testing.T) {
	confirmPaymentComplianceForTest(t)
	originalAPIKey := setting.CreemApiKey
	originalProducts := setting.CreemProducts
	originalWebhookSecret := setting.CreemWebhookSecret
	t.Cleanup(func() {
		setting.CreemApiKey = originalAPIKey
		setting.CreemProducts = originalProducts
		setting.CreemWebhookSecret = originalWebhookSecret
	})

	setting.CreemWebhookSecret = ""
	setting.CreemApiKey = "creem_api_key"
	setting.CreemProducts = `[{"productId":"prod_123"}]`
	require.False(t, isCreemWebhookEnabled())

	setting.CreemWebhookSecret = "creem_secret"
	require.True(t, isCreemWebhookEnabled())

	setting.CreemProducts = "[]"
	require.False(t, isCreemTopUpEnabled())
	require.True(t, isCreemWebhookEnabled())

	oldDB, oldLog, oldRedis := model.DB, model.LOG_DB, common.RedisEnabled
	oldType, oldLogType := common.MainDatabaseType(), common.LogDatabaseType()
	oldTestMode := setting.CreemTestMode
	t.Cleanup(func() {
		model.DB, model.LOG_DB, common.RedisEnabled = oldDB, oldLog, oldRedis
		common.SetDatabaseTypes(oldType, oldLogType)
		setting.CreemTestMode = oldTestMode
		_ = model.PurgeSubscriptionPlanCache()
	})
	setting.CreemTestMode = true
	db := setupModelListControllerTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.TopUp{}, &model.Log{}, &model.SubscriptionPlan{}, &model.SubscriptionOrder{}, &model.UserSubscription{}))
	user := model.User{Username: "creem-user", Quota: 80}
	require.NoError(t, db.Create(&user).Error)
	plan := model.SubscriptionPlan{Title: "Plan", Enabled: true, PriceAmount: 2, CreemProductId: "prod_plan", DurationUnit: "day", DurationValue: 1, TotalAmount: 500}
	require.NoError(t, db.Create(&plan).Error)
	require.NoError(t, model.PurgeSubscriptionPlanCache())
	q, err := model.QuoteSubscription(user.Id, plan, model.PaymentProviderCreem, model.PaymentMethodCreem, subscriptionMerchant(model.PaymentProviderCreem), "USD", "immediate")
	require.NoError(t, err)
	require.NoError(t, q.CreateOrder("creem-plan"))
	order := model.GetSubscriptionOrderByTradeNo("creem-plan")
	require.NotNil(t, order)
	const body = `{"eventType":"checkout.completed","id":"checkout_test","object":{"request_id":"creem-plan","units":1,"order":{"type":"onetime","status":"paid","amount_paid":200,"amount_due":200,"currency":"USD","id":"order_test","transaction":"tx_test","mode":"test","product":"prod_plan"},"product":{"id":"prod_plan","billing_type":"onetime"}}}`
	signature := generateCreemSignature(body, setting.CreemWebhookSecret)
	deliver := func(payload, sig string) int {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest(http.MethodPost, "/api/creem/webhook", strings.NewReader(payload))
		c.Request.Header.Set(CreemSignatureHeader, sig)
		CreemWebhook(c)
		c.Writer.WriteHeaderNow()
		return w.Code
	}
	setting.CreemWebhookSecret = ""
	assert.Equal(t, http.StatusForbidden, deliver(body, signature))
	setting.CreemWebhookSecret = "creem_secret"
	operation_setting.GetPaymentSetting().ComplianceConfirmed = false
	assert.Equal(t, http.StatusForbidden, deliver(body, signature))
	operation_setting.GetPaymentSetting().ComplianceConfirmed = true
	assert.Equal(t, http.StatusUnauthorized, deliver(body, ""))
	assert.Equal(t, http.StatusUnauthorized, deliver(body, "invalid"))
	for _, mismatch := range []string{
		strings.Replace(body, `"mode":"test"`, `"mode":"prod"`, 1),
		strings.Replace(body, `"amount_paid":200`, `"amount_paid":199`, 1),
		strings.ReplaceAll(body, `"onetime"`, `"recurring"`),
		strings.Replace(body, `"product":"prod_plan"`, `"product":"prod_other"`, 1),
		strings.Replace(body, `"tx_test"`, `""`, 1),
	} {
		assert.Equal(t, http.StatusInternalServerError, deliver(mismatch, generateCreemSignature(mismatch, setting.CreemWebhookSecret)))
	}
	require.NoError(t, db.First(&order, order.Id).Error)
	require.Equal(t, common.TopUpStatusPending, order.Status)
	for range 2 {
		require.Equal(t, http.StatusOK, deliver(body, signature))
	}
	require.NoError(t, db.First(&order, order.Id).Error)
	assert.Equal(t, common.TopUpStatusSuccess, order.Status)
	var subscriptions []model.UserSubscription
	require.NoError(t, db.Where("user_id = ?", user.Id).Find(&subscriptions).Error)
	require.Len(t, subscriptions, 1)
	assert.EqualValues(t, 500, subscriptions[0].AmountTotal)
	require.NoError(t, db.First(&user, user.Id).Error)
	assert.Equal(t, 80, user.Quota)
	setting.CreemApiKey = ""
	assert.False(t, isCreemWebhookEnabled())
}

func TestWaffoWebhookEnabledRequiresTopUpAndWebhookConfig(t *testing.T) {
	confirmPaymentComplianceForTest(t)
	originalEnabled := setting.WaffoEnabled
	originalSandbox := setting.WaffoSandbox
	originalAPIKey := setting.WaffoApiKey
	originalPrivateKey := setting.WaffoPrivateKey
	originalPublicCert := setting.WaffoPublicCert
	originalSandboxAPIKey := setting.WaffoSandboxApiKey
	originalSandboxPrivateKey := setting.WaffoSandboxPrivateKey
	originalSandboxPublicCert := setting.WaffoSandboxPublicCert
	t.Cleanup(func() {
		setting.WaffoEnabled = originalEnabled
		setting.WaffoSandbox = originalSandbox
		setting.WaffoApiKey = originalAPIKey
		setting.WaffoPrivateKey = originalPrivateKey
		setting.WaffoPublicCert = originalPublicCert
		setting.WaffoSandboxApiKey = originalSandboxAPIKey
		setting.WaffoSandboxPrivateKey = originalSandboxPrivateKey
		setting.WaffoSandboxPublicCert = originalSandboxPublicCert
	})

	setting.WaffoEnabled = true
	setting.WaffoSandbox = false
	setting.WaffoApiKey = ""
	setting.WaffoPrivateKey = "private"
	setting.WaffoPublicCert = "public"
	require.False(t, isWaffoWebhookEnabled())

	setting.WaffoApiKey = "api"
	require.True(t, isWaffoWebhookEnabled())

	setting.WaffoEnabled = false
	require.False(t, isWaffoWebhookEnabled())

	setting.WaffoEnabled = true
	setting.WaffoSandbox = true
	setting.WaffoSandboxApiKey = ""
	setting.WaffoSandboxPrivateKey = "sandbox_private"
	setting.WaffoSandboxPublicCert = "sandbox_public"
	require.False(t, isWaffoWebhookEnabled())

	setting.WaffoSandboxApiKey = "sandbox_api"
	require.True(t, isWaffoWebhookEnabled())
}

func TestWaffoPancakeWebhookForSubscriptionOnlySite(t *testing.T) {
	confirmPaymentComplianceForTest(t)
	originalMerchantID := setting.WaffoPancakeMerchantID
	originalPrivateKey := setting.WaffoPancakePrivateKey
	originalProductID := setting.WaffoPancakeProductID
	originalStoreID := setting.WaffoPancakeStoreID
	t.Cleanup(func() {
		setting.WaffoPancakeMerchantID = originalMerchantID
		setting.WaffoPancakePrivateKey = originalPrivateKey
		setting.WaffoPancakeProductID = originalProductID
		setting.WaffoPancakeStoreID = originalStoreID
	})

	setting.WaffoPancakeStoreID = "store"
	setting.WaffoPancakeMerchantID = ""
	setting.WaffoPancakePrivateKey = "private"
	setting.WaffoPancakeProductID = "product"
	require.False(t, isWaffoPancakeWebhookEnabled())

	setting.WaffoPancakeMerchantID = "merchant"
	require.True(t, isWaffoPancakeWebhookEnabled())

	setting.WaffoPancakeProductID = ""
	require.False(t, isWaffoPancakeTopUpEnabled())
	require.True(t, isWaffoPancakeWebhookEnabled())
	setting.WaffoPancakeStoreID = ""
	require.False(t, isWaffoPancakeWebhookEnabled())

	setting.WaffoPancakeStoreID = "store"
	setting.WaffoPancakeProductID = "product"
	setting.WaffoPancakePrivateKey = ""
	require.False(t, isWaffoPancakeWebhookEnabled())
}

func TestEpayWebhookEnabledRequiresTopUpAndWebhookConfig(t *testing.T) {
	confirmPaymentComplianceForTest(t)
	originalPayAddress := operation_setting.PayAddress
	originalEpayID := operation_setting.EpayId
	originalEpayKey := operation_setting.EpayKey
	paymentSetting := operation_setting.GetPaymentSetting()
	originalSignType := paymentSetting.EpaySignType
	originalMerchantPrivateKey := paymentSetting.EpayMerchantPrivateKey
	originalPlatformPublicKey := paymentSetting.EpayPlatformPublicKey
	originalPayMethods := operation_setting.PayMethods
	t.Cleanup(func() {
		operation_setting.PayAddress = originalPayAddress
		operation_setting.EpayId = originalEpayID
		operation_setting.EpayKey = originalEpayKey
		paymentSetting.EpaySignType = originalSignType
		paymentSetting.EpayMerchantPrivateKey = originalMerchantPrivateKey
		paymentSetting.EpayPlatformPublicKey = originalPlatformPublicKey
		operation_setting.PayMethods = originalPayMethods
	})

	operation_setting.PayAddress = "https://pay.example.com"
	operation_setting.EpayId = "epay_id"
	operation_setting.EpayKey = ""
	paymentSetting.EpaySignType = operation_setting.EpaySignTypeMD5
	operation_setting.PayMethods = []map[string]string{{"type": "alipay"}}
	require.False(t, isEpayWebhookEnabled())

	operation_setting.EpayKey = "epay_key"
	require.True(t, isEpayWebhookEnabled())

	operation_setting.PayMethods = nil
	require.False(t, isEpayWebhookEnabled())

	// RSA needs both keys, and the MD5 key no longer counts.
	operation_setting.PayMethods = []map[string]string{{"type": "alipay"}}
	paymentSetting.EpaySignType = operation_setting.EpaySignTypeRSA
	paymentSetting.EpayMerchantPrivateKey = "merchant_private_key"
	paymentSetting.EpayPlatformPublicKey = ""
	require.False(t, isEpayWebhookEnabled())

	paymentSetting.EpayPlatformPublicKey = "platform_public_key"
	operation_setting.EpayKey = ""
	require.True(t, isEpayWebhookEnabled())
}

// epayCallbackCase is one callback sent to every Epay callback endpoint.
type epayCallbackCase struct {
	name         string
	params       map[string]string
	validPending bool
}

// setupEpayCallbackTest configures an Epay gateway and leaves model.DB nil:
// rejected callbacks and valid non-success events must never reach settlement,
// so an accidental attempt to settle fails the test.
func setupEpayCallbackTest(t *testing.T) {
	t.Helper()
	confirmPaymentComplianceForTest(t)
	originalPayAddress := operation_setting.PayAddress
	originalEpayID := operation_setting.EpayId
	originalEpayKey := operation_setting.EpayKey
	paymentSetting := operation_setting.GetPaymentSetting()
	originalSignType := paymentSetting.EpaySignType
	originalMerchantPrivateKey := paymentSetting.EpayMerchantPrivateKey
	originalPlatformPublicKey := paymentSetting.EpayPlatformPublicKey
	originalPayMethods := operation_setting.PayMethods
	originalServerAddress := system_setting.ServerAddress
	originalDB := model.DB
	t.Cleanup(func() {
		operation_setting.PayAddress = originalPayAddress
		operation_setting.EpayId = originalEpayID
		operation_setting.EpayKey = originalEpayKey
		paymentSetting.EpaySignType = originalSignType
		paymentSetting.EpayMerchantPrivateKey = originalMerchantPrivateKey
		paymentSetting.EpayPlatformPublicKey = originalPlatformPublicKey
		operation_setting.PayMethods = originalPayMethods
		system_setting.ServerAddress = originalServerAddress
		model.DB = originalDB
	})
	operation_setting.PayAddress = "https://pay.example.com"
	operation_setting.EpayId = "epay_id"
	operation_setting.PayMethods = []map[string]string{{"type": "alipay"}}
	system_setting.ServerAddress = "https://dashboard.example.com"
	model.DB = nil
}

// assertEpayCallbacksVerifyBeforeSettlement sends each callback to the top-up
// and subscription endpoints by GET and POST. Only a valid pending callback is
// accepted; every other callback is rejected.
func assertEpayCallbacksVerifyBeforeSettlement(t *testing.T, cases []epayCallbackCase) {
	t.Helper()
	endpoints := []struct {
		name             string
		path             string
		handler          gin.HandlerFunc
		status           int
		rejectedBody     string
		pendingBody      string
		rejectedLocation string
		pendingLocation  string
	}{
		{
			name: "topup notify", path: "/api/user/epay/notify", handler: EpayNotify,
			status: http.StatusOK, rejectedBody: "fail", pendingBody: "success",
		},
		{
			name: "subscription notify", path: "/api/subscription/epay/notify", handler: SubscriptionEpayNotify,
			status: http.StatusOK, rejectedBody: "fail", pendingBody: "fail",
		},
		{
			name: "subscription return", path: "/api/subscription/epay/return", handler: SubscriptionEpayReturn,
			status:           http.StatusFound,
			rejectedLocation: "https://dashboard.example.com/wallet?pay=fail",
			pendingLocation:  "https://dashboard.example.com/wallet?pay=pending",
		},
	}
	router := gin.New()
	for _, endpoint := range endpoints {
		router.Any(endpoint.path, endpoint.handler)
	}
	for _, endpoint := range endpoints {
		for _, method := range []string{http.MethodGet, http.MethodPost} {
			for _, tc := range cases {
				t.Run(endpoint.name+"/"+method+"/"+tc.name, func(t *testing.T) {
					params := url.Values{}
					for key, value := range tc.params {
						params.Set(key, value)
					}
					request := httptest.NewRequest(method, endpoint.path+"?"+params.Encode(), nil)
					if method == http.MethodPost {
						request = httptest.NewRequest(method, endpoint.path, strings.NewReader(params.Encode()))
						request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
					}
					recorder := httptest.NewRecorder()
					require.NotPanics(t, func() { router.ServeHTTP(recorder, request) })
					assert.Equal(t, endpoint.status, recorder.Code)
					wantBody, wantLocation := endpoint.rejectedBody, endpoint.rejectedLocation
					if tc.validPending {
						wantBody, wantLocation = endpoint.pendingBody, endpoint.pendingLocation
					}
					if wantBody != "" {
						assert.Equal(t, wantBody, recorder.Body.String())
					}
					assert.Equal(t, wantLocation, recorder.Header().Get("Location"))
				})
			}
		}
	}
}

// newEpayRSAKeyPairForTest returns a throwaway key pair as single-line Base64
// text, the format Epay merchant consoles show.
func newEpayRSAKeyPairForTest(t *testing.T) (string, string) {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	require.NoError(t, err)
	privateDER, err := x509.MarshalPKCS8PrivateKey(key)
	require.NoError(t, err)
	publicDER, err := x509.MarshalPKIXPublicKey(&key.PublicKey)
	require.NoError(t, err)
	return base64.StdEncoding.EncodeToString(privateDER), base64.StdEncoding.EncodeToString(publicDER)
}

func TestEpayCallbacksVerifyBeforeSettlement(t *testing.T) {
	setupEpayCallbackTest(t)
	paymentSetting := operation_setting.GetPaymentSetting()
	paymentSetting.EpaySignType = operation_setting.EpaySignTypeMD5
	operation_setting.EpayKey = "test-key"
	require.True(t, isEpayWebhookEnabled())

	// Both ambiguous maps below had this same valid signing string in v0.0.4.
	// This must fail because of parameter ambiguity, not a mismatched signature.
	ambiguousSign := epay.MD5String("money=1.00&name=item&out_trade_no=other&out_trade_no=order&pid=epay_id&trade_status=TRADE_SUCCESS&type=alipay", "test-key")
	pendingSign := epay.MD5String("money=1.00&name=item%26other&out_trade_no=order&pid=epay_id&trade_status=WAIT_BUYER_PAY&type=alipay", "test-key")
	rows := []struct {
		name         string
		productName  string
		tradeNo      string
		status       string
		sign         string
		validPending bool
	}{
		{"separator in product name", "item&out_trade_no=other", "order", epay.StatusTradeSuccess, ambiguousSign, false},
		{"separator in order number", "item", "other&out_trade_no=order", epay.StatusTradeSuccess, ambiguousSign, false},
		{"invalid signature", "item", "order", epay.StatusTradeSuccess, "invalid", false},
		{"missing signature", "item", "order", epay.StatusTradeSuccess, "", false},
		{"valid pending with literal percent escape", "item%26other", "order", "WAIT_BUYER_PAY", pendingSign, true},
	}
	cases := make([]epayCallbackCase, 0, len(rows))
	for _, row := range rows {
		params := map[string]string{
			"pid": "epay_id", "type": "alipay", "money": "1.00",
			"name": row.productName, "out_trade_no": row.tradeNo,
			"trade_status": row.status, "sign_type": "MD5",
		}
		if row.sign != "" {
			params["sign"] = row.sign
		}
		cases = append(cases, epayCallbackCase{name: row.name, params: params, validPending: row.validPending})
	}
	assertEpayCallbacksVerifyBeforeSettlement(t, cases)
}

func TestEpayRSAModeSignsOrdersAndVerifiesCallbacks(t *testing.T) {
	setupEpayCallbackTest(t)
	paymentSetting := operation_setting.GetPaymentSetting()
	merchantPrivateKey, merchantPublicKey := newEpayRSAKeyPairForTest(t)
	platformPrivateKey, platformPublicKey := newEpayRSAKeyPairForTest(t)
	paymentSetting.EpaySignType = operation_setting.EpaySignTypeRSA
	// A leftover MD5 key must not be accepted once RSA is selected.
	operation_setting.EpayKey = "test-key"
	paymentSetting.EpayMerchantPrivateKey = merchantPrivateKey
	paymentSetting.EpayPlatformPublicKey = platformPublicKey
	require.True(t, isEpayWebhookEnabled())

	client := GetEpayClient()
	require.NotNil(t, client)
	notifyURL, err := url.Parse("https://dashboard.example.com/api/user/epay/notify")
	require.NoError(t, err)
	returnURL, err := url.Parse("https://dashboard.example.com/usage-logs")
	require.NoError(t, err)
	paymentURL, order, err := client.Purchase(&epay.PurchaseArgs{
		Type: "alipay", ServiceTradeNo: "order", Name: "TUC1", Money: "1.00",
		Device: epay.PC, NotifyUrl: notifyURL, ReturnUrl: returnURL,
	})
	require.NoError(t, err)
	assert.Equal(t, "https://pay.example.com/api/pay/submit", paymentURL)
	assert.Equal(t, epay.SignTypeRSA, order["sign_type"])

	// The platform side holds the merchant public key and signs callbacks with its own private key.
	platform, err := epay.NewClient(&epay.Config{
		PartnerID: "epay_id", SignType: epay.SignTypeRSA,
		MerchantPrivateKey: platformPrivateKey, PlatformPublicKey: merchantPublicKey,
	}, "https://pay.example.com")
	require.NoError(t, err)
	verifiedOrder, err := platform.Verify(order)
	require.NoError(t, err)
	assert.True(t, verifiedOrder.VerifyStatus)

	pending, err := platform.SignParams(map[string]string{
		"type": "alipay", "money": "1.00", "name": "item", "out_trade_no": "order", "trade_status": "WAIT_BUYER_PAY",
	})
	require.NoError(t, err)
	paidFields := map[string]string{
		"type": "alipay", "money": "1.00", "name": "item", "out_trade_no": "order", "trade_status": epay.StatusTradeSuccess,
	}
	paid, err := platform.SignParams(paidFields)
	require.NoError(t, err)
	tampered := maps.Clone(paid)
	tampered["money"] = "100.00"
	merchantSigned, err := client.SignParams(paidFields)
	require.NoError(t, err)
	md5Client, err := epay.NewClient(&epay.Config{PartnerID: "epay_id", Key: "test-key"}, "https://pay.example.com")
	require.NoError(t, err)
	md5Signed, err := md5Client.SignParams(paidFields)
	require.NoError(t, err)
	unsigned := maps.Clone(paid)
	delete(unsigned, "sign")

	assertEpayCallbacksVerifyBeforeSettlement(t, []epayCallbackCase{
		{name: "valid pending signed by platform", params: pending, validPending: true},
		{name: "tampered amount", params: tampered},
		{name: "signed with merchant key", params: merchantSigned},
		{name: "MD5 signature in RSA mode", params: md5Signed},
		{name: "missing signature", params: unsigned},
	})
}

func TestUpdateOptionValidatesEpaySignSettings(t *testing.T) {
	db := setupModelListControllerTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.Option{}))
	originalOptionMap := common.OptionMap
	paymentSetting := operation_setting.GetPaymentSetting()
	originalSignType := paymentSetting.EpaySignType
	originalMerchantPrivateKey := paymentSetting.EpayMerchantPrivateKey
	originalPlatformPublicKey := paymentSetting.EpayPlatformPublicKey
	t.Cleanup(func() {
		common.OptionMap = originalOptionMap
		paymentSetting.EpaySignType = originalSignType
		paymentSetting.EpayMerchantPrivateKey = originalMerchantPrivateKey
		paymentSetting.EpayPlatformPublicKey = originalPlatformPublicKey
	})
	// A site upgraded from an MD5-only release has no saved RSA settings.
	common.OptionMap = map[string]string{
		operation_setting.EpaySignTypeOptionKey:           operation_setting.EpaySignTypeMD5,
		operation_setting.EpayMerchantPrivateKeyOptionKey: "",
		operation_setting.EpayPlatformPublicKeyOptionKey:  "",
	}
	paymentSetting.EpaySignType = operation_setting.EpaySignTypeMD5
	paymentSetting.EpayMerchantPrivateKey = ""
	paymentSetting.EpayPlatformPublicKey = ""
	signTypeKey := operation_setting.EpaySignTypeOptionKey
	privateKeyKey := operation_setting.EpayMerchantPrivateKeyOptionKey
	publicKeyKey := operation_setting.EpayPlatformPublicKeyOptionKey
	merchantPrivateKey, _ := newEpayRSAKeyPairForTest(t)
	_, platformPublicKey := newEpayRSAKeyPairForTest(t)
	const privateKeyError = "The Epay merchant private key is missing or invalid"
	const publicKeyError = "The Epay platform public key is missing or invalid"

	steps := []struct {
		name      string
		key       string
		value     string
		wantError string
	}{
		{"unknown signature type", signTypeKey, "SHA1", "Epay signature type must be MD5 or RSA"},
		{"RSA before keys are saved", signTypeKey, "RSA", privateKeyError},
		{"malformed private key", privateKeyKey, "not a key", privateKeyError},
		{"public key in the private key field", privateKeyKey, platformPublicKey, privateKeyError},
		{"save private key", privateKeyKey, merchantPrivateKey, ""},
		{"RSA before the public key is saved", signTypeKey, "RSA", publicKeyError},
		{"private key in the public key field", publicKeyKey, merchantPrivateKey, publicKeyError},
		{"save public key", publicKeyKey, platformPublicKey, ""},
		{"switch to RSA", signTypeKey, "RSA", ""},
		{"clear private key while RSA is active", privateKeyKey, "", privateKeyError},
		{"switch back to MD5", signTypeKey, "MD5", ""},
	}
	for _, step := range steps {
		err := model.UpdateOption(step.key, step.value)
		if step.wantError == "" {
			require.NoError(t, err, step.name)
			continue
		}
		require.Error(t, err, step.name)
		assert.Equal(t, step.wantError, err.Error(), step.name)
	}
	assert.Equal(t, operation_setting.EpaySignTypeMD5, paymentSetting.EpaySignType)
	assert.Equal(t, merchantPrivateKey, paymentSetting.EpayMerchantPrivateKey)
	assert.Equal(t, platformPublicKey, paymentSetting.EpayPlatformPublicKey)

	// The private key is never sent back to the settings page; the public key may be.
	recorder := httptest.NewRecorder()
	context, _ := gin.CreateTestContext(recorder)
	context.Request = httptest.NewRequest(http.MethodGet, "/api/option/", nil)
	GetOptions(context)
	var response struct {
		Success bool           `json:"success"`
		Data    []model.Option `json:"data"`
	}
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &response))
	require.True(t, response.Success)
	returned := make(map[string]string, len(response.Data))
	for _, option := range response.Data {
		returned[option.Key] = option.Value
	}
	assert.Equal(t, operation_setting.EpaySignTypeMD5, returned[signTypeKey])
	assert.Equal(t, platformPublicKey, returned[publicKeyKey])
	assert.NotContains(t, returned, privateKeyKey)
}

func TestStripePaidWebhookRetries(t *testing.T) {
	confirmPaymentComplianceForTest(t)
	oldDB, oldLog, oldRedis := model.DB, model.LOG_DB, common.RedisEnabled
	oldType, oldLogType := common.MainDatabaseType(), common.LogDatabaseType()
	oldKey, oldSecret, oldPrice := setting.StripeApiSecret, setting.StripeWebhookSecret, setting.StripePriceId
	oldQuota, oldRate := common.QuotaPerUnit, operation_setting.USDExchangeRate
	t.Cleanup(func() {
		model.DB, model.LOG_DB, common.RedisEnabled = oldDB, oldLog, oldRedis
		common.SetDatabaseTypes(oldType, oldLogType)
		setting.StripeApiSecret, setting.StripeWebhookSecret, setting.StripePriceId = oldKey, oldSecret, oldPrice
		common.QuotaPerUnit, operation_setting.USDExchangeRate = oldQuota, oldRate
		_ = model.PurgeSubscriptionPlanCache()
	})
	setting.StripeApiSecret, setting.StripeWebhookSecret, setting.StripePriceId = "sk_test_fixture", "whsec_fixture", "price_test"
	common.QuotaPerUnit, operation_setting.USDExchangeRate = 500000, 7
	db := setupModelListControllerTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.TopUp{}, &model.Log{}, &model.SubscriptionPlan{}, &model.SubscriptionOrder{}, &model.UserSubscription{}))
	u := model.User{Username: "stripe-test", Quota: 7}
	require.NoError(t, db.Create(&u).Error)
	plan := model.SubscriptionPlan{Title: "Test", StripePriceId: "price_test", PriceAmount: 2000, Currency: "USD", Enabled: true, DurationUnit: "day", DurationValue: 1, TotalAmount: 5000}
	require.NoError(t, db.Create(&plan).Error)
	_ = model.PurgeSubscriptionPlanCache()

	var planMetadata map[string]string
	deliver := func(session, eventType, status string, valid bool) int {
		object := gin.H{
			"id": session, "mode": "payment", "status": "complete", "payment_status": status, "customer": "cus_fixture", "amount_total": 200, "currency": "usd",
		}
		if session == "cs_plan" {
			object["amount_total"], object["currency"] = 1400000, "cny"
			if planMetadata != nil {
				object["metadata"] = planMetadata
			}
		}
		body, err := common.Marshal(gin.H{"type": eventType, "data": gin.H{"object": object}})
		require.NoError(t, err)
		signature := "invalid"
		if valid {
			signed := webhook.GenerateTestSignedPayload(&webhook.UnsignedPayload{Payload: body, Secret: setting.StripeWebhookSecret})
			signature = signed.Header
		}
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest(http.MethodPost, "/api/stripe/webhook", bytes.NewReader(body))
		c.Request.Header.Set("Stripe-Signature", signature)
		StripeWebhook(c)
		c.Writer.WriteHeaderNow()
		return w.Code
	}
	const completed = "checkout.session.completed"
	const asyncPaid = "checkout.session.async_payment_succeeded"
	const asyncFailed = "checkout.session.async_payment_failed"
	topup := model.TopUp{UserId: u.Id, TradeNo: stripeTradeNo("cs_wallet"), Amount: 2, Money: 2, PaymentProvider: model.PaymentProviderStripe, PaymentMethod: model.PaymentMethodStripe, Status: common.TopUpStatusPending}
	require.NoError(t, topup.Insert())
	assert.Equal(t, http.StatusBadRequest, deliver("cs_wallet", completed, "paid", false))
	assert.Equal(t, http.StatusOK, deliver("cs_unrelated", completed, "paid", true))
	assert.Equal(t, http.StatusOK, deliver("cs_wallet", completed, "unpaid", true))
	require.NoError(t, db.First(&topup, topup.Id).Error)
	require.Equal(t, common.TopUpStatusPending, topup.Status)
	// A broken subscription lookup must not be treated as an absent subscription.
	require.NoError(t, db.Migrator().RenameTable("subscription_orders", "unavailable_orders"))
	assert.Equal(t, http.StatusServiceUnavailable, deliver("cs_wallet", completed, "paid", true))
	assert.Equal(t, http.StatusServiceUnavailable, deliver("cs_wallet", asyncFailed, "unpaid", true))
	require.NoError(t, db.Migrator().RenameTable("unavailable_orders", "subscription_orders"))

	require.NoError(t, db.Exec("CREATE TRIGGER fail_credit BEFORE UPDATE OF quota ON users BEGIN SELECT RAISE(ABORT, 'credit failed'); END").Error)
	assert.Equal(t, http.StatusServiceUnavailable, deliver("cs_wallet", completed, "paid", true))
	require.NoError(t, db.First(&topup, topup.Id).Error)
	require.Equal(t, common.TopUpStatusPending, topup.Status)
	require.NoError(t, db.First(&u, u.Id).Error)
	assert.Equal(t, 7, u.Quota)
	require.NoError(t, db.Exec("DROP TRIGGER fail_credit").Error)
	assert.Equal(t, http.StatusOK, deliver("cs_wallet", completed, "paid", true))
	assert.Equal(t, http.StatusOK, deliver("cs_wallet", asyncPaid, "paid", true))
	require.NoError(t, db.First(&u, u.Id).Error)
	assert.Equal(t, 1000007, u.Quota)
	var logs int64
	require.NoError(t, db.Model(&model.Log{}).Where("user_id = ? AND type = ?", u.Id, model.LogTypeTopup).Count(&logs).Error)
	assert.Equal(t, int64(1), logs)

	q, err := model.QuoteSubscription(u.Id, plan, model.PaymentProviderStripe, model.PaymentMethodStripe, subscriptionMerchant(model.PaymentProviderStripe), "CNY", "immediate")
	require.NoError(t, err)
	require.NoError(t, q.CreateOrder(stripeTradeNo("cs_plan")))
	sub := model.GetSubscriptionOrderByTradeNo(stripeTradeNo("cs_plan"))
	require.NotNil(t, sub)
	// Missing product metadata is valid for a wallet top-up but cannot grant a plan.
	assert.Equal(t, http.StatusServiceUnavailable, deliver("cs_plan", completed, "paid", true))
	require.NoError(t, db.First(&sub, sub.Id).Error)
	require.Equal(t, common.TopUpStatusPending, sub.Status)
	planMetadata = map[string]string{"subscription_price": plan.StripePriceId}
	require.NoError(t, db.Exec("CREATE TRIGGER fail_plan BEFORE INSERT ON user_subscriptions BEGIN SELECT RAISE(ABORT, 'activation failed'); END").Error)
	assert.Equal(t, http.StatusServiceUnavailable, deliver("cs_plan", asyncPaid, "paid", true))
	require.NoError(t, db.First(&sub, sub.Id).Error)
	assert.Equal(t, common.TopUpStatusPending, sub.Status)
	require.NoError(t, db.Exec("DROP TRIGGER fail_plan").Error)
	for range 2 {
		assert.Equal(t, http.StatusOK, deliver("cs_plan", asyncPaid, "paid", true))
	}

	failed := model.SubscriptionOrder{UserId: u.Id, PlanId: plan.Id, TradeNo: stripeTradeNo("cs_failed_plan"), PaymentProvider: model.PaymentProviderStripe, Status: common.TopUpStatusPending}
	failedWallet := model.TopUp{UserId: u.Id, TradeNo: stripeTradeNo("cs_failed_wallet"), PaymentProvider: model.PaymentProviderStripe, Status: common.TopUpStatusPending}
	other := model.SubscriptionOrder{UserId: u.Id, PlanId: plan.Id, TradeNo: stripeTradeNo("cs_other"), PaymentProvider: model.PaymentProviderCreem, Status: common.TopUpStatusPending}
	require.NoError(t, failed.Insert())
	require.NoError(t, failedWallet.Insert())
	require.NoError(t, other.Insert())
	for _, session := range []string{"cs_failed_plan", "cs_failed_wallet", "cs_plan", "cs_wallet", "cs_other"} {
		for range 2 {
			assert.Equal(t, http.StatusOK, deliver(session, asyncFailed, "unpaid", true))
		}
	}
	require.NoError(t, db.First(&failed, failed.Id).Error)
	require.NoError(t, db.First(&failedWallet, failedWallet.Id).Error)
	require.NoError(t, db.First(&sub, sub.Id).Error)
	require.NoError(t, db.First(&topup, topup.Id).Error)
	require.NoError(t, db.First(&other, other.Id).Error)
	assert.Equal(t, common.TopUpStatusFailed, failed.Status)
	assert.Positive(t, failed.CompleteTime)
	assert.Equal(t, common.TopUpStatusFailed, failedWallet.Status)
	assert.Equal(t, common.TopUpStatusSuccess, sub.Status)
	assert.Equal(t, common.TopUpStatusSuccess, topup.Status)
	assert.Equal(t, common.TopUpStatusPending, other.Status)
	var count int64
	require.NoError(t, db.Model(&model.UserSubscription{}).Where("user_id = ? AND plan_id = ?", u.Id, plan.Id).Count(&count).Error)
	assert.Equal(t, int64(1), count)
}

func TestSubscriptionCheckoutRejectsInvalidRequests(t *testing.T) {
	const input = `{"plan_id":1,"provider":"balance","payment_method":"balance","activation":"immediate"`
	for _, s := range []string{`,"plan_id":2}`, `,"\u0070lan_id":2}`, `,"user_id":2}`, `,"PRICE":0}`, `,"amount":0}`, `,"currency":"USD"}`, `,"rate":1}`, `,"discount":1}`, `,"activation":null}`, `} {}`, `,"Plan_ID":5}`} {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Set("id", 1)
		c.Request = httptest.NewRequest(http.MethodPost, "/", strings.NewReader(input+s))
		_, err := readSubscriptionCheckout(c, "")
		assert.Error(t, err, s)
	}
	for _, s := range []string{`"1"`, `null`, `1.2`, `-1`, `0`, `"1 OR 1=1"`, `true`, `999999999999999999999`} {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Set("id", 1)
		c.Request = httptest.NewRequest(http.MethodPost, "/", strings.NewReader(strings.Replace(input+"}", ":1", ":"+s, 1)))
		_, err := readSubscriptionCheckout(c, "")
		assert.Error(t, err, s)
	}
	for _, s := range []string{"0.001", "1e2", "-1", "0.999", "1.", ".1", "1 00", "2.0x", "1.0.0"} {
		assert.Zero(t, subscriptionPaymentMinor(s), s)
	}
	assert.EqualValues(t, 25900, subscriptionPaymentMinor("259.00"))
}

func TestSubscriptionQuoteRequiresNewConfirmation(t *testing.T) {
	confirmPaymentComplianceForTest(t)
	previous, prevLog, rate, unit := model.DB, model.LOG_DB, operation_setting.USDExchangeRate, common.QuotaPerUnit
	t.Cleanup(func() {
		model.DB, model.LOG_DB, operation_setting.USDExchangeRate, common.QuotaPerUnit = previous, prevLog, rate, unit
	})
	db := setupModelListControllerTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.Log{}, &model.SubscriptionPlan{}, &model.SubscriptionOrder{}, &model.UserSubscription{}))
	user := model.User{Username: "quote-buyer", Quota: 10000000}
	plan := model.SubscriptionPlan{Title: "test", Currency: "CNY", PriceAmount: 70, ActivationMode: "extend", Enabled: true, DurationUnit: "day", DurationValue: 1}
	require.NoError(t, db.Create(&user).Error)
	require.NoError(t, db.Create(&plan).Error)
	operation_setting.USDExchangeRate, common.QuotaPerUnit = 7, 500000
	body := gin.H{"provider": "balance", "payment_method": "balance", "activation": "extend", "plan_id": plan.Id}
	call := func(handler gin.HandlerFunc) []byte {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Set("id", user.Id)
		c.Request = httptest.NewRequest(http.MethodPost, "/", strings.NewReader(common.GetJsonString(body)))
		handler(c)
		return w.Body.Bytes()
	}
	var res struct {
		Data []struct {
			Version string                 `json:"quote_version"`
			Amount  string                 `json:"amount"`
			Plan    model.SubscriptionPlan `json:"plan"`
			Rate    string                 `json:"usd_to_cny"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(call(GetSubscriptionQuote), &res))
	require.Len(t, res.Data, 1)
	assert.Equal(t, "10.00", res.Data[0].Amount)
	assert.Equal(t, "7", res.Data[0].Rate)
	assert.Equal(t, plan.Id, res.Data[0].Plan.Id)
	assert.Equal(t, "CNY", res.Data[0].Plan.Currency)
	assert.Equal(t, 70.0, res.Data[0].Plan.PriceAmount)
	body["currency"] = "USD"
	body["quote_version"] = res.Data[0].Version
	operation_setting.USDExchangeRate = 8
	assert.Contains(t, string(call(SubscriptionRequestBalancePay)), `"success":false`)
	operation_setting.USDExchangeRate = 7
	body["activation"] = "immediate"
	assert.Contains(t, string(call(SubscriptionRequestBalancePay)), `"success":false`)
	body["activation"] = "extend"
	body["quote_version"] = strings.Repeat("a", 32) + res.Data[0].Version[32:]
	assert.Contains(t, string(call(SubscriptionRequestBalancePay)), `"success":false`)
	body["quote_version"] = res.Data[0].Version
	require.NoError(t, db.First(&user, user.Id).Error)
	assert.Equal(t, 10000000, user.Quota)
	assert.Contains(t, string(call(SubscriptionRequestBalancePay)), `"success":true`)
	// The browser may have lost a successful response. A retry confirms that
	// exact purchase even after a price change, without opening another term.
	operation_setting.USDExchangeRate = 8
	assert.Contains(t, string(call(SubscriptionRequestBalancePay)), `"success":true`)
	body["activation"] = "immediate"
	assert.Contains(t, string(call(SubscriptionRequestBalancePay)), `"success":false`)
	body["activation"] = "extend"
	body["quote_version"] = res.Data[0].Version[:33] + strings.Repeat("0", 64)
	assert.Contains(t, string(call(SubscriptionRequestBalancePay)), `"success":false`)
	operation_setting.USDExchangeRate = 7
	require.NoError(t, db.First(&user, user.Id).Error)
	assert.Equal(t, 5000000, user.Quota)
	var logs int64
	require.NoError(t, db.Model(&model.Log{}).Where("user_id = ? AND type = ?", user.Id, model.LogTypeTopup).Count(&logs).Error)
	assert.EqualValues(t, 1, logs)
	delete(body, "currency")
	delete(body, "quote_version")
	first := res.Data[0].Version
	// A new quote must describe the exact benefits that will be granted.
	require.NoError(t, db.Model(&plan).Updates(map[string]any{"title": "revised", "total_amount": 420000, "duration_value": 3}).Error)
	require.NoError(t, common.Unmarshal(call(GetSubscriptionQuote), &res))
	require.Len(t, res.Data, 1)
	require.NotEqual(t, first, res.Data[0].Version)
	assert.Equal(t, "revised", res.Data[0].Plan.Title)
	assert.EqualValues(t, 420000, res.Data[0].Plan.TotalAmount)
	assert.Equal(t, 3, res.Data[0].Plan.DurationValue)
	body["currency"], body["quote_version"] = "USD", res.Data[0].Version
	assert.Contains(t, string(call(SubscriptionRequestBalancePay)), `"success":true`)
	require.NoError(t, db.First(&user, user.Id).Error)
	assert.Zero(t, user.Quota)
	var term model.UserSubscription
	require.NoError(t, db.Where("user_id = ?", user.Id).Last(&term).Error)
	assert.Equal(t, res.Data[0].Plan.TotalAmount, term.AmountTotal)
}

type subscriptionProductTransport func(*http.Request) (*http.Response, error)

func (f subscriptionProductTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}

func TestSubscriptionPricesMatchConfiguredProducts(t *testing.T) {
	confirmPaymentComplianceForTest(t)
	oldDB, oldLog, oldRedis := model.DB, model.LOG_DB, common.RedisEnabled
	oldMain, oldLogType := common.MainDatabaseType(), common.LogDatabaseType()
	oldKey, oldSecret, oldPrice := setting.StripeApiSecret, setting.StripeWebhookSecret, setting.StripePriceId
	oldCreemKey, oldCreemSecret, oldMode := setting.CreemApiKey, setting.CreemWebhookSecret, setting.CreemTestMode
	oldRate := operation_setting.USDExchangeRate
	oldBackend, oldHTTP := stripe.GetBackend(stripe.APIBackend), http.DefaultTransport
	t.Cleanup(func() {
		model.DB, model.LOG_DB, common.RedisEnabled = oldDB, oldLog, oldRedis
		common.SetDatabaseTypes(oldMain, oldLogType)
		setting.StripeApiSecret, setting.StripeWebhookSecret, setting.StripePriceId = oldKey, oldSecret, oldPrice
		setting.CreemApiKey, setting.CreemWebhookSecret, setting.CreemTestMode = oldCreemKey, oldCreemSecret, oldMode
		operation_setting.USDExchangeRate = oldRate
		stripe.SetBackend(stripe.APIBackend, oldBackend)
		http.DefaultTransport = oldHTTP
	})
	setting.StripeApiSecret, setting.StripeWebhookSecret, setting.StripePriceId = "sk_test_fixture", "whsec_fixture", ""
	setting.CreemApiKey, setting.CreemWebhookSecret, setting.CreemTestMode = "creem_fixture", "creem_webhook", true
	operation_setting.USDExchangeRate = 7
	db := setupModelListControllerTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.SubscriptionPlan{}, &model.SubscriptionOrder{}))
	require.NoError(t, db.Create(&model.User{Id: 1, Username: "stripe-checkout"}).Error)
	plan := model.SubscriptionPlan{Title: "Plan", PriceAmount: 10, Currency: "USD", Enabled: true, StripePriceId: "price_plan", CreemProductId: "prod_plan", DurationUnit: "day", DurationValue: 1}
	require.NoError(t, db.Create(&plan).Error)
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Set("id", 1)
	c.Request = httptest.NewRequest(http.MethodPost, "/", nil)
	const creem = `{"id":"prod_plan","price":7000,"currency":"CNY","status":"active","tax_mode":"inclusive","mode":"test","billing_type":"onetime"}`
	const once = `{"id":"price_plan","active":true,"billing_scheme":"per_unit","type":"one_time","currency":"usd","unit_amount":1000}`
	const multi = `{"id":"price_plan","active":true,"billing_scheme":"per_unit","type":"recurring","currency":"usd","unit_amount":1000,"recurring":{"usage_type":"licensed","interval":"month"},"currency_options":{"cny":{"unit_amount":7000},"eur":{"unit_amount":890}}}`
	for _, tc := range []struct {
		name, provider, product string
		want                    map[string]int64
	}{
		{"Stripe one-time", "stripe", once, map[string]int64{"USD": 1000}},
		{"Stripe inconsistent billing type", "stripe", strings.Replace(multi, "recurring", "one_time", 1), nil},
		{"Stripe both currencies", "stripe", multi, map[string]int64{"USD": 1000, "CNY": 7000}},
		{"Stripe outdated yuan option", "stripe", strings.Replace(multi, "7000", "6999", 1), map[string]int64{"USD": 1000}},
		{"Stripe usage pricing", "stripe", strings.Replace(multi, "licensed", "metered", 1), nil},
		{"Creem recurring yuan", "creem", strings.Replace(creem, "onetime", "recurring", 1), map[string]int64{"CNY": 7000}},
		{"Creem unknown type", "creem", strings.Replace(creem, "onetime", "unknown", 1), nil},
		{"Creem fixed yuan", "creem", creem, map[string]int64{"CNY": 7000}},
		{"Creem price changed", "creem", strings.Replace(creem, "7000", "6900", 1), nil},
		{"Creem unknown currency", "creem", strings.Replace(creem, "CNY", "EUR", 1), nil},
		{"Creem wrong product", "creem", strings.Replace(creem, "prod_plan", "prod_other", 1), nil},
		{"Creem test vs live", "creem", strings.Replace(creem, "test", "prod", 1), nil},
		{"Creem tax added later", "creem", strings.Replace(creem, "inclusive", "exclusive", 1), nil},
		{"Creem variable price", "creem", strings.Replace(creem, "}", `,"pay_what_you_want":true}`, 1), nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			transport := subscriptionProductTransport(func(r *http.Request) (*http.Response, error) {
				assert.Equal(t, http.MethodGet, r.Method)
				if tc.provider == "stripe" {
					assert.Equal(t, "/v1/prices/price_plan", r.URL.Path)
					assert.Contains(t, r.URL.RawQuery, "currency_options")
				} else {
					assert.Equal(t, "https://test-api.creem.io/v1/products/prod_plan", r.URL.String())
					assert.Equal(t, setting.CreemApiKey, r.Header.Get("x-api-key"))
				}
				return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"application/json"}}, Body: io.NopCloser(strings.NewReader(tc.product)), Request: r}, nil
			})
			http.DefaultTransport = transport
			stripe.SetBackend(stripe.APIBackend, stripe.GetBackendWithConfig(stripe.APIBackend, &stripe.BackendConfig{HTTPClient: &http.Client{Transport: transport}, MaxNetworkRetries: stripe.Int64(0)}))
			quotes, err := subscriptionQuotes(c, subscriptionCheckout{PlanID: plan.Id, Provider: tc.provider, Method: tc.provider, Activation: "immediate"})
			if tc.want == nil {
				require.Error(t, err)
				assert.Empty(t, quotes)
				return
			}
			require.NoError(t, err)
			got := map[string]int64{}
			for _, q := range quotes {
				got[q.Currency] = q.Minor
				assert.Equal(t, strings.Contains(tc.product, `"recurring"`), q.Recurring)
			}
			assert.Equal(t, tc.want, got)
		})
	}

	for _, tc := range []struct {
		name, price, mode, id string
		amount                int
	}{
		{"single payment", once, "payment", "cs_single", 1000},
		{"recurring subscription", multi, "subscription", "cs_recurring", 1000},
		{"mismatched checkout", once, "payment", "cs_mismatch", 999},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var expired, created bool
			transport := subscriptionProductTransport(func(r *http.Request) (*http.Response, error) {
				body := tc.price
				switch r.Method + " " + r.URL.Path {
				case "GET /v1/prices/price_plan":
				case "POST /v1/checkout/sessions":
					created = true
					assert.NoError(t, r.ParseForm())
					assert.Equal(t, tc.mode, r.PostForm.Get("mode"))
					assert.Equal(t, "price_plan", r.PostForm.Get("line_items[0][price]"))
					assert.Equal(t, "price_plan", r.PostForm.Get("metadata[subscription_price]"))
					assert.Equal(t, "usd", r.PostForm.Get("currency"))
					body = common.GetJsonString(gin.H{"id": tc.id, "url": "https://checkout.stripe.com/fixture", "status": "open", "mode": tc.mode, "amount_total": tc.amount, "currency": "usd"})
				case "POST /v1/checkout/sessions/" + tc.id + "/expire":
					expired = true
					body = `{"status":"expired"}`
				default:
					t.Errorf("unexpected Stripe request %s %s", r.Method, r.URL.Path)
				}
				return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"application/json"}}, Body: io.NopCloser(strings.NewReader(body)), Request: r}, nil
			})
			stripe.SetBackend(stripe.APIBackend, stripe.GetBackendWithConfig(stripe.APIBackend, &stripe.BackendConfig{HTTPClient: &http.Client{Transport: transport}, MaxNetworkRetries: stripe.Int64(0)}))
			req := subscriptionCheckout{PlanID: plan.Id, Provider: "stripe", Method: "stripe", Activation: "immediate", Currency: "USD"}
			quotes, err := subscriptionQuotes(c, req)
			require.NoError(t, err)
			require.NotEmpty(t, quotes)
			q := quotes[0]
			req.Version = q.Version()
			w := httptest.NewRecorder()
			pay, _ := gin.CreateTestContext(w)
			pay.Set("id", 1)
			pay.Request = httptest.NewRequest(http.MethodPost, "/api/subscription/stripe/pay", strings.NewReader(common.GetJsonString(req)))
			SubscriptionRequestStripePay(pay)
			require.True(t, created, w.Body.String())
			order, err := model.FindSubscriptionOrderByTradeNo(stripeTradeNo(tc.id))
			require.NoError(t, err)
			if tc.amount != 1000 {
				assert.Nil(t, order)
				assert.True(t, expired)
				assert.NotContains(t, w.Body.String(), "pay_link")
				return
			}
			require.NotNil(t, order)
			assert.Equal(t, req.Version, order.QuoteVersion)
			assert.False(t, expired)
			assert.Contains(t, w.Body.String(), "https://checkout.stripe.com/fixture")
			q.Recurring = !q.Recurring
			assert.NotEqual(t, q.Version(), req.Version)
		})
	}
}
