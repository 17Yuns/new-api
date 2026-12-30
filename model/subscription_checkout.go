package model

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"math"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

const (
	SubscriptionImmediate = "immediate"
	SubscriptionExtend    = "extend"
	SubscriptionChoice    = "choice"
)

var ErrSubscriptionPaymentMismatch = errors.New("subscription payment does not match the order")

// SubscriptionQuote is computed entirely by the server. The browser receives
// the public plan and payment terms, never the internal settlement snapshot.
type SubscriptionQuote struct {
	UserID      int              `json:"user_id"`
	Plan        SubscriptionPlan `json:"plan"`
	Provider    string           `json:"provider"`
	Method      string           `json:"method"`
	Merchant    string           `json:"merchant"`
	Product     string           `json:"product"`
	Activation  string           `json:"activation"`
	Currency    string           `json:"currency"`
	USDToCNY    string           `json:"usd_to_cny"`
	Minor       int64            `json:"minor"`
	WalletQuota int              `json:"wallet_quota"`
	CheckoutID  string           `json:"checkout_id,omitempty"`
	Recurring   bool             `json:"recurring,omitempty"`
}

// SubscriptionReceipt contains only facts taken from a verified provider
// notification. Never persist a full callback, buyer details or a signature.
type SubscriptionReceipt struct {
	Transaction string `json:"transaction"`
	Provider    string `json:"provider"`
	Method      string `json:"method"`
	Merchant    string `json:"merchant"`
	Product     string `json:"product"`
	Currency    string `json:"currency"`
	Minor       int64  `json:"minor"`
	Paid        bool   `json:"paid"`
	Recurring   bool   `json:"recurring,omitempty"`
}

func (q SubscriptionQuote) Version() string {
	raw, err := common.Marshal(q)
	if err != nil {
		return ""
	}
	return fmt.Sprintf("%x", sha256.Sum256(raw))
}

func (q SubscriptionQuote) Amount() decimal.Decimal {
	return decimal.NewFromInt(q.Minor).Shift(-2)
}

func (p *SubscriptionPlan) ValidatePricing() error {
	if p.Currency == "" {
		p.Currency = "USD"
	}
	if p.Currency != "USD" && p.Currency != "CNY" {
		return common.NewMessage("Invalid plan currency")
	}
	if p.ActivationMode == "" {
		p.ActivationMode = SubscriptionImmediate
	}
	switch p.ActivationMode {
	case SubscriptionImmediate, SubscriptionExtend, SubscriptionChoice:
	default:
		return common.NewMessage("Invalid subscription activation mode")
	}
	if math.IsInf(p.PriceAmount, 0) || math.IsNaN(p.PriceAmount) || p.PriceAmount < 0 || p.PriceAmount > 9999 ||
		!decimal.NewFromFloat(p.PriceAmount).Shift(6).IsInteger() {
		return common.NewMessage("Invalid plan price")
	}
	return nil
}

// QuoteSubscription always starts from the original price, never a displayed
// value. Both supported settlement currencies have two fractional digits.
func QuoteSubscription(userID int, plan SubscriptionPlan, provider, method, merchant, currency, activation string) (SubscriptionQuote, error) {
	var empty SubscriptionQuote
	if !plan.Enabled || plan.Id <= 0 || userID <= 0 {
		return empty, common.NewMessage("Subscription plan is not enabled")
	}
	if err := plan.ValidatePricing(); err != nil {
		return empty, err
	}
	plan.NormalizeDefaults()
	if activation == "" && plan.ActivationMode != SubscriptionChoice {
		activation = plan.ActivationMode
	}
	if (activation != SubscriptionImmediate && activation != SubscriptionExtend) || (plan.ActivationMode != SubscriptionChoice && plan.ActivationMode != activation) {
		return empty, common.NewMessage("Invalid subscription activation mode")
	}
	q := SubscriptionQuote{UserID: userID, Plan: plan, Provider: provider, Method: method, Merchant: merchant, Currency: currency, Activation: activation}
	if method == "" || len(method) > 50 || (provider != PaymentProviderEpay && method != provider) || merchant == "" {
		return empty, common.NewMessage("Payment method does not exist")
	}
	// Read the exchange rate, payment methods and wallet unit from the same
	// published configuration, including when rechecking a pending purchase.
	common.OptionMapRWMutex.RLock()
	defer common.OptionMapRWMutex.RUnlock()
	switch provider {
	case PaymentProviderBalance:
		q.CheckoutID = common.GetUUID()
		if !*plan.AllowBalancePay {
			return empty, common.NewMessage("This plan does not allow balance redemption")
		}
		if currency != "USD" {
			return empty, common.NewMessage("Unsupported payment currency")
		}
	case PaymentProviderEpay:
		if currency != "CNY" || !operation_setting.ContainsPayMethod(method) {
			return empty, common.NewMessage("Unsupported payment currency")
		}
	case PaymentProviderStripe:
		q.Product = plan.StripePriceId
	case PaymentProviderCreem:
		q.Product = plan.CreemProductId
	case PaymentProviderWaffoPancake:
		q.Product = plan.WaffoPancakeProductId
		if currency != "USD" {
			return empty, common.NewMessage("Unsupported payment currency")
		}
	default:
		return empty, common.NewMessage("Payment method does not exist")
	}
	if (currency != "USD" && currency != "CNY") || (provider != PaymentProviderBalance && provider != PaymentProviderEpay && strings.TrimSpace(q.Product) == "") {
		return empty, common.NewMessage("Unsupported payment currency")
	}
	amount, rate, err := plan.settlementAmount(currency)
	if err != nil {
		return empty, err
	}
	if amount.IsZero() && provider != PaymentProviderBalance {
		return empty, common.NewMessage("Invalid payment amount")
	}
	q.USDToCNY = rate
	q.Minor = amount.Shift(2).IntPart()
	if provider == PaymentProviderBalance && q.Minor > 0 {
		if common.QuotaPerUnit <= 0 || math.IsInf(common.QuotaPerUnit, 0) || math.IsNaN(common.QuotaPerUnit) {
			return empty, common.NewMessage("Quota unit is misconfigured")
		}
		required, err := common.WalletQuotaFromDecimalStrict(q.Amount().Mul(decimal.NewFromFloat(common.QuotaPerUnit)).Ceil())
		if err != nil || required <= 0 {
			return empty, common.NewMessage("Invalid payment amount")
		}
		q.WalletQuota = required
	}
	return q, nil
}

func balanceTradeNo(userID int, checkoutID string) string {
	return fmt.Sprintf("SUBBALUSR%dNO%s", userID, checkoutID)
}

// A completed checkout can be confirmed after the exchange rate or plan has
// changed. This read never grants a subscription or authorizes a new charge.
func PaidBalanceSubscription(userID int, checkoutID string) (*SubscriptionQuote, error) {
	var order SubscriptionOrder
	tradeNo := balanceTradeNo(userID, checkoutID)
	result := DB.Where("trade_no = ?", tradeNo).Limit(1).Find(&order)
	if result.Error != nil || result.RowsAffected == 0 {
		return nil, result.Error
	}
	var quote SubscriptionQuote
	if order.Status != common.TopUpStatusSuccess || order.TradeNo != tradeNo || order.UserId != userID ||
		order.PaymentProvider != PaymentProviderBalance || order.PaymentMethod != PaymentMethodBalance ||
		common.UnmarshalJsonStr(order.Snapshot, &quote) != nil || quote.CheckoutID != checkoutID || quote.UserID != userID ||
		quote.Provider != order.PaymentProvider || quote.Method != order.PaymentMethod || quote.Plan.Id != order.PlanId ||
		quote.Currency != order.Currency || quote.Minor != order.AmountMinor || quote.Version() != order.QuoteVersion {
		return nil, ErrSubscriptionPaymentMismatch
	}
	return &quote, nil
}

func (q SubscriptionQuote) checkCurrent(tx *gorm.DB) error {
	var plan SubscriptionPlan
	if err := lockForUpdate(tx).First(&plan, q.Plan.Id).Error; err != nil {
		return err
	}
	current, err := QuoteSubscription(q.UserID, plan, q.Provider, q.Method, q.Merchant, q.Currency, q.Activation)
	if err != nil {
		return err
	}
	// The provider's billing type is fetched again during confirmation,
	// outside the SQL transaction, and is pinned in the quote version.
	current.Recurring = q.Recurring
	current.CheckoutID = q.CheckoutID
	if q.Version() == "" || current.Version() != q.Version() {
		return common.NewMessage("The subscription quote changed. Review the new price and confirm again.")
	}
	return nil
}

func (q SubscriptionQuote) order(tradeNo string) (*SubscriptionOrder, error) {
	snapshot, err := common.Marshal(q)
	if err != nil {
		return nil, err
	}
	return &SubscriptionOrder{UserId: q.UserID, PlanId: q.Plan.Id, TradeNo: tradeNo, Money: q.Amount().InexactFloat64(),
		PaymentMethod: q.Method, PaymentProvider: q.Provider, Status: common.TopUpStatusPending, CreateTime: common.GetTimestamp(),
		Currency: q.Currency, AmountMinor: q.Minor, Snapshot: string(snapshot), QuoteVersion: q.Version()}, nil
}

// Re-check the plan and purchase limit under the same lock as the insert.
// Provider network calls are kept outside this transaction.
func (q SubscriptionQuote) CreateOrder(tradeNo string) error {
	if tradeNo == "" || q.Provider == PaymentProviderBalance {
		return ErrSubscriptionPaymentMismatch
	}
	order, err := q.order(tradeNo)
	if err != nil {
		return err
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		if err := q.checkCurrent(tx); err != nil {
			return err
		}
		var user User
		if err := lockForUpdate(tx).Select("id").First(&user, q.UserID).Error; err != nil {
			return err
		}
		if err := q.Plan.checkPurchaseLimit(tx, q.UserID); err != nil {
			return err
		}
		return tx.Create(order).Error
	})
}

func (p *SubscriptionPlan) checkPurchaseLimit(tx *gorm.DB, userID int) error {
	if p.MaxPurchasePerUser <= 0 {
		return nil
	}
	var count int64
	if err := tx.Model(&UserSubscription{}).Where("user_id = ? AND plan_id = ?", userID, p.Id).Count(&count).Error; err != nil {
		return err
	}
	if count >= int64(p.MaxPurchasePerUser) {
		return common.NewMessage("Purchase limit for this plan has been reached")
	}
	return nil
}

func (o *SubscriptionOrder) verifyReceipt(receipt SubscriptionReceipt) (*SubscriptionQuote, error) {
	var quote SubscriptionQuote
	if o.Snapshot == "" || common.UnmarshalJsonStr(o.Snapshot, &quote) != nil || o.QuoteVersion == "" || quote.Version() != o.QuoteVersion ||
		o.UserId != quote.UserID || o.PlanId != quote.Plan.Id || o.PaymentProvider != quote.Provider || o.PaymentMethod != quote.Method ||
		o.AmountMinor != quote.Minor || o.Currency != quote.Currency || o.Money != quote.Amount().InexactFloat64() ||
		!receipt.Paid || receipt.Provider == PaymentProviderBalance || receipt.Provider != quote.Provider || receipt.Method != quote.Method ||
		receipt.Merchant != quote.Merchant || receipt.Recurring != quote.Recurring || receipt.Currency != quote.Currency || receipt.Minor <= 0 || receipt.Minor != quote.Minor ||
		strings.TrimSpace(receipt.Transaction) == "" || receipt.Product != quote.Product {
		return nil, ErrSubscriptionPaymentMismatch
	}
	// Distinct orders must not claim the same provider transaction. A nullable
	// unique key also permits pre-migration and unpaid rows to coexist.
	key := fmt.Sprintf("%x", sha256.Sum256([]byte(receipt.Provider+"\x00"+receipt.Transaction)))
	if o.TransactionKey != nil && *o.TransactionKey != key {
		return nil, ErrSubscriptionPaymentMismatch
	}
	o.TransactionKey = &key
	return &quote, nil
}

// SubscriptionSettlementAmount also prices unsaved plans for the merchant's product form.
func SubscriptionSettlementAmount(price float64, source, currency string) (decimal.Decimal, error) {
	plan := SubscriptionPlan{PriceAmount: price, Currency: source}
	if err := plan.ValidatePricing(); err != nil {
		return decimal.Zero, err
	}
	common.OptionMapRWMutex.RLock()
	amount, _, err := plan.settlementAmount(currency)
	common.OptionMapRWMutex.RUnlock()
	return amount, err
}

func (plan SubscriptionPlan) settlementAmount(currency string) (decimal.Decimal, string, error) {
	if currency != "USD" && currency != "CNY" {
		return decimal.Zero, "", common.NewMessage("Unsupported payment currency")
	}
	rateSnapshot := ""
	amount := decimal.NewFromFloat(plan.PriceAmount)
	if currency != plan.Currency {
		rate := operation_setting.USDExchangeRate
		if rate <= 0 || math.IsNaN(rate) || math.IsInf(rate, 0) {
			return decimal.Zero, "", common.NewMessage("Invalid USD to CNY exchange rate")
		}
		exchange := decimal.NewFromFloat(rate)
		rateSnapshot = exchange.String()
		if plan.Currency == "USD" {
			amount = amount.Mul(exchange)
		} else {
			amount = amount.DivRound(exchange, 2)
		}
	}
	minor := amount.Shift(2).Round(0)
	if minor.GreaterThan(decimal.NewFromInt(common.MaxWalletQuota)) || (minor.IsZero() && plan.PriceAmount > 0) {
		return decimal.Zero, "", common.NewMessage("Invalid payment amount")
	}
	return minor.Shift(-2), rateSnapshot, nil
}
