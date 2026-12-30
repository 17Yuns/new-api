package controller

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stripe/stripe-go/v81"
	"github.com/stripe/stripe-go/v81/price"
	"github.com/tidwall/gjson"
)

// Parse only exact major-unit amounts. Never round a notification up to
// the required price, or silently accept an exponent or a numeric suffix.
func subscriptionPaymentMinor(value string) int64 {
	whole, cents, hasFraction := strings.Cut(value, ".")
	if whole == "" || len(whole) > 14 || (hasFraction && (cents == "" || len(cents) > 2)) {
		return 0
	}
	for _, r := range whole + cents {
		if r < '0' || r > '9' {
			return 0
		}
	}
	minor, err := strconv.ParseInt(whole+(cents + "00")[:2], 10, 64)
	if err != nil {
		return 0
	}
	return minor
}

type subscriptionCheckout struct {
	PlanID     int    `json:"plan_id"`
	Provider   string `json:"provider"`
	Method     string `json:"payment_method"`
	Activation string `json:"activation"`
	Currency   string `json:"currency"`
	Version    string `json:"quote_version"`
	CheckoutID string `json:"-"`
}

// Require a flat object with exact key spelling. Ordinary JSON struct binding
// silently accepts duplicate members and case aliases.
func readSubscriptionCheckout(c *gin.Context, provider string) (subscriptionCheckout, error) {
	var req subscriptionCheckout
	invalid := common.NewMessage("Invalid parameters")
	data, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 4096))
	if err != nil || c.GetInt("id") <= 0 || !gjson.ValidBytes(data) {
		return req, invalid
	}
	obj := gjson.ParseBytes(data)
	if !obj.IsObject() {
		return req, invalid
	}
	seen := map[string]bool{}
	valid := true
	obj.ForEach(func(k, v gjson.Result) bool {
		if seen[k.Str] {
			valid = false
			return false
		}
		seen[k.Str] = true
		switch k.Str {
		case "plan_id":
			valid = v.Type == gjson.Number
		case "payment_method", "provider", "activation":
			valid = v.Type == gjson.String && v.Str != ""
		case "currency", "quote_version":
			valid = provider != "" && v.Type == gjson.String && v.Str != ""
		default:
			valid = false
		}
		return valid
	})
	if !valid || common.Unmarshal(data, &req) != nil {
		return req, invalid
	}
	if provider == model.PaymentProviderBalance {
		req.CheckoutID, req.Version, _ = strings.Cut(req.Version, ".")
		if len(req.CheckoutID) != 32 || strings.Trim(req.CheckoutID, "0123456789abcdef") != "" {
			return req, invalid
		}
	}
	if req.PlanID <= 0 || req.Provider == "" || req.Method == "" || req.Activation == "" ||
		(provider != "" && (provider != req.Provider || len(req.Version) != 64 || !slices.Contains([]string{"USD", "CNY"}, req.Currency))) {
		return req, invalid
	}
	return req, nil
}

// Stripe and Creem signatures are scoped to the configured merchant endpoint.
// Pin that endpoint and environment, without storing usable credentials.
func subscriptionMerchant(provider string) string {
	switch provider {
	case model.PaymentProviderBalance:
		return "wallet"
	case model.PaymentProviderEpay:
		return operation_setting.EpayId
	case model.PaymentProviderWaffoPancake:
		return setting.WaffoPancakeStoreID
	case model.PaymentProviderStripe:
		return fmt.Sprintf("stripe:%t:%x", strings.Contains(setting.StripeApiSecret, "_live_"), common.Sha256Raw([]byte(setting.StripeWebhookSecret)))
	case model.PaymentProviderCreem:
		return fmt.Sprintf("creem:%t:%x", setting.CreemTestMode, common.Sha256Raw([]byte(setting.CreemWebhookSecret)))
	}
	return ""
}

type subscriptionProductPrice struct {
	Minor     int64
	Recurring bool
}

// Load fixed prices using the merchant credentials. A product is usable only
// when its price for that currency agrees with the server's current quote.
func subscriptionPrices(ctx context.Context, plan model.SubscriptionPlan, provider string) (map[string]subscriptionProductPrice, error) {
	unavailable := common.NewMessage("Cannot verify the subscription product or price")
	switch provider {
	case model.PaymentProviderBalance:
		return map[string]subscriptionProductPrice{"USD": {}}, nil
	case model.PaymentProviderEpay:
		if isEpayTopUpEnabled() && GetEpayClient() != nil {
			return map[string]subscriptionProductPrice{"CNY": {}}, nil
		}
	case model.PaymentProviderWaffoPancake:
		if isWaffoPancakeWebhookEnabled() && strings.TrimSpace(plan.WaffoPancakeProductId) != "" && strings.TrimSpace(setting.WaffoPancakeStoreID) != "" {
			return map[string]subscriptionProductPrice{"USD": {}}, nil
		}
	case model.PaymentProviderStripe:
		if !isStripeWebhookEnabled() || plan.StripePriceId == "" {
			break
		}
		client := price.Client{B: stripe.GetBackend(stripe.APIBackend), Key: setting.StripeApiSecret}
		params := &stripe.PriceParams{}
		params.Context = ctx
		params.AddExpand("currency_options")
		p, err := client.Get(plan.StripePriceId, params)
		if err != nil || p == nil || !p.Active || p.ID != plan.StripePriceId || p.BillingScheme != "per_unit" ||
			p.CustomUnitAmount != nil || p.TransformQuantity != nil ||
			p.Livemode != strings.Contains(setting.StripeApiSecret, "_live_") {
			break
		}
		recurring := p.Type == stripe.PriceTypeRecurring
		if recurring {
			if p.Recurring == nil || p.Recurring.UsageType != "licensed" {
				break
			}
		} else if p.Type != stripe.PriceTypeOneTime || p.Recurring != nil {
			break
		}
		currencies := map[string]subscriptionProductPrice{}
		if p.UnitAmount > 0 && (p.UnitAmountDecimal == 0 || p.UnitAmountDecimal == float64(p.UnitAmount)) {
			currencies[strings.ToUpper(string(p.Currency))] = subscriptionProductPrice{Minor: p.UnitAmount, Recurring: recurring}
		}
		for code, opt := range p.CurrencyOptions {
			if opt != nil && opt.CustomUnitAmount == nil && opt.UnitAmount > 0 && (opt.UnitAmountDecimal == 0 || opt.UnitAmountDecimal == float64(opt.UnitAmount)) {
				currencies[strings.ToUpper(code)] = subscriptionProductPrice{Minor: opt.UnitAmount, Recurring: recurring}
			}
		}
		return currencies, nil
	case model.PaymentProviderCreem:
		if !isCreemWebhookEnabled() || plan.CreemProductId == "" {
			break
		}
		host := "https://api.creem.io"
		if setting.CreemTestMode {
			host = "https://test-api.creem.io"
		}
		request, err := http.NewRequestWithContext(ctx, http.MethodGet, host+"/v1/products/"+url.PathEscape(plan.CreemProductId), nil)
		if err != nil {
			return nil, unavailable
		}
		request.Header.Set("x-api-key", setting.CreemApiKey)
		client := &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		resp, err := client.Do(request)
		if err != nil {
			return nil, unavailable
		}
		defer resp.Body.Close()
		var p struct {
			ID              string `json:"id"`
			Currency        string `json:"currency"`
			Price           int64  `json:"price"`
			Status          string `json:"status"`
			Mode            string `json:"mode"`
			TaxMode         string `json:"tax_mode"`
			BillingType     string `json:"billing_type"`
			TrialPeriodDays int    `json:"trial_period_days"`
			Variable        bool   `json:"pay_what_you_want"`
			UsagePrices     []any  `json:"usage_prices"`
			NetPricing      bool   `json:"business_net_pricing"`
		}
		if resp.StatusCode != http.StatusOK || common.DecodeJsonBody(io.LimitReader(resp.Body, 1<<20), &p) != nil || p.ID != plan.CreemProductId ||
			p.Price <= 0 || p.Status != "active" || !matchesCreemMode(p.Mode) || p.TaxMode != "inclusive" ||
			(p.BillingType != "onetime" && p.BillingType != "recurring") ||
			p.TrialPeriodDays != 0 || p.Variable || p.NetPricing || len(p.UsagePrices) > 0 {
			break
		}
		return map[string]subscriptionProductPrice{strings.ToUpper(p.Currency): {Minor: p.Price, Recurring: p.BillingType == "recurring"}}, nil
	default:
		return nil, common.NewMessage("Payment method does not exist")
	}
	return nil, unavailable
}

func subscriptionQuotes(c *gin.Context, req subscriptionCheckout) ([]model.SubscriptionQuote, error) {
	userID := c.GetInt("id")
	var plan model.SubscriptionPlan
	if err := model.DB.Where("id = ? AND enabled = ?", req.PlanID, true).First(&plan).Error; err != nil {
		return nil, common.NewMessage("Subscription plan is not enabled")
	}
	// A retried wallet confirmation may already own the final slot. The
	// locked grant still checks the limit for every new purchase.
	if plan.MaxPurchasePerUser > 0 && req.CheckoutID == "" {
		count, err := model.CountUserSubscriptionsByPlan(userID, plan.Id)
		if err != nil {
			return nil, err
		}
		if count >= int64(plan.MaxPurchasePerUser) {
			return nil, common.NewMessage("Purchase limit for this plan has been reached")
		}
	}
	merchant := subscriptionMerchant(req.Provider)
	prices, err := subscriptionPrices(c.Request.Context(), plan, req.Provider)
	if err != nil {
		return nil, err
	}
	var quotes []model.SubscriptionQuote
	var quoteErr error
	for _, currency := range []string{"USD", "CNY"} {
		price, ok := prices[currency]
		if !ok {
			continue
		}
		q, err := model.QuoteSubscription(userID, plan, req.Provider, req.Method, merchant, currency, req.Activation)
		if err != nil {
			quoteErr = err
			continue
		}
		if price.Minor != 0 && q.Minor != price.Minor {
			continue
		}
		q.Recurring = price.Recurring
		if req.CheckoutID != "" {
			q.CheckoutID = req.CheckoutID
		}
		quotes = append(quotes, q)
	}
	if len(quotes) == 0 {
		if quoteErr != nil {
			return nil, quoteErr
		}
		return nil, common.NewMessage("Cannot verify the subscription product or price")
	}
	return quotes, nil
}

func GetSubscriptionQuote(c *gin.Context) {
	if !requirePaymentCompliance(c) {
		return
	}
	req, err := readSubscriptionCheckout(c, "")
	if err != nil {
		common.ApiError(c, err)
		return
	}
	quotes, err := subscriptionQuotes(c, req)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	result := make([]gin.H, 0, len(quotes))
	for _, q := range quotes {
		version := q.Version()
		if q.CheckoutID != "" {
			version = q.CheckoutID + "." + version
		}
		// Return the same public plan fields as GetSubscriptionPlans, taken
		// from this quote so a refreshed price never shows old benefits.
		result = append(result, gin.H{
			"plan":          q.Plan,
			"usd_to_cny":    q.USDToCNY,
			"amount":        q.Amount().StringFixed(2),
			"currency":      q.Currency,
			"quote_version": version,
			"wallet_quota":  q.WalletQuota,
			"recurring":     q.Recurring,
		})
	}
	common.ApiSuccess(c, result)
}

func confirmedSubscriptionQuote(c *gin.Context, provider string) (model.SubscriptionQuote, bool) {
	var empty model.SubscriptionQuote
	if !requirePaymentCompliance(c) {
		return empty, false
	}
	req, err := readSubscriptionCheckout(c, provider)
	if err != nil {
		common.ApiError(c, err)
		return empty, false
	}
	if provider == model.PaymentProviderBalance {
		paid, err := model.PaidBalanceSubscription(c.GetInt("id"), req.CheckoutID)
		if err != nil {
			common.ApiErrorStatus(c, http.StatusServiceUnavailable, common.NewMessage("Payment request failed"))
			return empty, false
		}
		if paid != nil {
			if paid.Version() != req.Version || paid.Plan.Id != req.PlanID || paid.Method != req.Method ||
				paid.Currency != req.Currency || paid.Activation != req.Activation {
				common.ApiErrorT(c, "Invalid parameters")
			} else {
				common.ApiSuccess(c, nil)
			}
			return empty, false
		}
	}
	quotes, err := subscriptionQuotes(c, req)
	if err != nil {
		common.ApiError(c, err)
		return empty, false
	}
	for _, q := range quotes {
		if q.Currency == req.Currency && q.Version() == req.Version {
			return q, true
		}
	}
	common.ApiErrorT(c, "The subscription quote changed. Review the new price and confirm again.")
	return empty, false
}
