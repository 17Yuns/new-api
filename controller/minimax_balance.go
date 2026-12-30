package controller

import (
	"context"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
)

// No channel proxy, base URL, header override or redirect receives the Admin Key.
var miniMaxClient = &http.Client{
	Timeout:       balanceQueryTimeout,
	Transport:     &http.Transport{TLSHandshakeTimeout: balanceQueryTimeout, IdleConnTimeout: balanceQueryTimeout},
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

func MiniMaxBalanceSettings(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	if c.Request.Method == http.MethodPost {
		var input struct {
			model.MiniMaxBalanceConfig
			Key    string `json:"admin_key"`
			Remove bool   `json:"remove"`
		}
		if common.DecodeJson(c.Request.Body, &input) != nil {
			common.ApiErrorT(c, "Invalid MiniMax balance settings")
			return
		}
		if err := model.SaveMiniMaxBalanceConfig(id, input.MiniMaxBalanceConfig, input.Key, input.Remove); err != nil {
			common.ApiError(c, err)
			return
		}
	}
	data, err := model.GetMiniMaxBalanceConfig(id)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": data})
}

func queryMiniMaxBalance(ctx context.Context, id int, scheduled bool, client *http.Client) (channelBalanceResult, error) {
	query, err := model.StartMiniMaxBalanceQuery(id, scheduled)
	if err != nil || query == nil {
		return channelBalanceResult{}, err
	}
	endpoint, currency := "https://api.minimax.cn/v1/admin/balance", "CNY"
	if query.Region == "global" {
		endpoint, currency = "https://api.minimax.io/v1/admin/balance", "USD"
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return channelBalanceResult{}, err
	}
	req.Header.Set("Authorization", "Bearer "+query.Credential)
	req.Header.Set("Accept", "application/json")
	fail := common.NewMessage("MiniMax balance query failed. Check the Admin Key and region.")
	resp, err := client.Do(req)
	if err != nil {
		return channelBalanceResult{}, fail
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return channelBalanceResult{}, fail
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxAdvancedCustomBalanceResponseBytes+1))
	var result struct {
		Available string `json:"available_amount"`
		Currency  string `json:"currency"`
		ErrorCode int    `json:"status_code"`
		Base      struct {
			Code int `json:"status_code"`
		} `json:"base_resp"`
	}
	if err != nil || len(body) > maxAdvancedCustomBalanceResponseBytes || common.Unmarshal(body, &result) != nil || result.ErrorCode != 0 || result.Base.Code != 0 || result.Currency != currency {
		return channelBalanceResult{}, fail
	}
	amount, err := strconv.ParseFloat(strings.TrimSpace(result.Available), 64)
	if err != nil || math.IsNaN(amount) || math.IsInf(amount, 0) {
		return channelBalanceResult{}, fail
	}
	var native model.ChannelBalanceDetail
	native.Amount = &amount
	native.Currency = currency
	usd, ok := usdBalance(native.BalanceResult)
	if !ok || math.IsNaN(usd) || math.IsInf(usd, 0) {
		return channelBalanceResult{}, common.NewMessage("Invalid exchange rate")
	}
	detail, notify, err := query.Save(amount, usd, currency)
	if err != nil {
		return channelBalanceResult{}, err
	}
	if notify {
		threshold := *query.AlertBelow
		service.NotifyChannelWatchers(fmt.Sprintf("minimax_balance_%d", id), func(lang string) (string, string) {
			return i18n.Translate(lang, i18n.MsgChannelMinimaxLowSubject), i18n.Translate(lang, i18n.MsgChannelMinimaxLowMessage, map[string]any{"Id": id, "Currency": currency, "Amount": amount, "Threshold": threshold})
		})
	}
	return channelBalanceResult{Balance: usd, Detail: detail}, nil
}

// The shared scheduler provides the cross-node lease. Each channel's persisted
// last attempt (including failures) determines when it becomes due again.
type miniMaxBalanceTask struct{}

func (miniMaxBalanceTask) Type() string { return "minimax_balance" }
func (miniMaxBalanceTask) Enabled() bool {
	ids, err := model.DueMiniMaxBalanceIDs(common.GetTimestamp())
	return err == nil && len(ids) > 0
}
func (miniMaxBalanceTask) Interval() time.Duration { return 0 }
func (miniMaxBalanceTask) NewPayload() any         { return nil }
func (miniMaxBalanceTask) Run(ctx context.Context, task *model.SystemTask, runnerID string) {
	ids, err := model.DueMiniMaxBalanceIDs(common.GetTimestamp())
	var failed []int
	for _, id := range ids {
		if ctx.Err() != nil {
			err = ctx.Err()
			break
		}
		if _, queryErr := queryMiniMaxBalance(ctx, id, true, miniMaxClient); queryErr != nil {
			failed = append(failed, id)
		}
	}
	status := model.SystemTaskStatusSucceeded
	if len(failed) > 0 {
		err = errors.New("MiniMax balance query failed. Check the Admin Key and region.")
	}
	if err != nil {
		status = model.SystemTaskStatusFailed
	}
	finishSystemTaskHandler(task, runnerID, status, gin.H{"failed_channels": failed, "total": len(ids)}, err)
}
