package controller

import (
	"io"
	"math"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGetDeepSeekBalanceUSD(t *testing.T) {
	tests := []struct {
		name            string
		responseJSON    string
		usdExchangeRate float64
		want            float64
		wantErrContains string
	}{
		{
			name:            "prefers USD when USD precedes CNY",
			responseJSON:    `{"balance_infos":[{"currency":"USD","total_balance":"12.50"},{"currency":"CNY","total_balance":"73.00"}]}`,
			usdExchangeRate: 7.3,
			want:            12.5,
		},
		{
			name:            "prefers USD when CNY precedes USD",
			responseJSON:    `{"balance_infos":[{"currency":"CNY","total_balance":"73.00"},{"currency":"USD","total_balance":"12.50"}]}`,
			usdExchangeRate: 7.3,
			want:            12.5,
		},
		{
			name:            "converts CNY when USD is absent",
			responseJSON:    `{"balance_infos":[{"currency":"CNY","total_balance":"73.00"}]}`,
			usdExchangeRate: 7.3,
			want:            10,
		},
		{
			name:            "converts CNY when USD balance is zero",
			responseJSON:    `{"balance_infos":[{"currency":"USD","total_balance":"0.00"},{"currency":"CNY","total_balance":"73.00"}]}`,
			usdExchangeRate: 7.3,
			want:            10,
		},
		{
			name:            "converts CNY when zero USD follows CNY",
			responseJSON:    `{"balance_infos":[{"currency":"CNY","total_balance":"73.00"},{"currency":"USD","total_balance":"0.00"}]}`,
			usdExchangeRate: 7.3,
			want:            10,
		},
		{
			name:            "returns zero when USD balance is zero and CNY is absent",
			responseJSON:    `{"balance_infos":[{"currency":"USD","total_balance":"0.00"}]}`,
			usdExchangeRate: 7.3,
			want:            0,
		},
		{
			name:            "returns error when USD and CNY are absent",
			responseJSON:    `{"balance_infos":[{"currency":"EUR","total_balance":"10.00"}]}`,
			usdExchangeRate: 7.3,
			wantErrContains: "currency USD or CNY not found",
		},
		{
			name:            "returns USD parse error instead of falling back to CNY",
			responseJSON:    `{"balance_infos":[{"currency":"USD","total_balance":"invalid"},{"currency":"CNY","total_balance":"73.00"}]}`,
			usdExchangeRate: 7.3,
			wantErrContains: "invalid syntax",
		},
		{
			name:            "rejects NaN USD balance",
			responseJSON:    `{"balance_infos":[{"currency":"USD","total_balance":"NaN"}]}`,
			usdExchangeRate: 7.3,
			wantErrContains: "USD balance must be finite",
		},
		{
			name:            "rejects negative USD balance",
			responseJSON:    `{"balance_infos":[{"currency":"USD","total_balance":"-1.00"}]}`,
			usdExchangeRate: 7.3,
			wantErrContains: "USD balance must be non-negative",
		},
		{
			name:            "rejects positive infinity CNY balance",
			responseJSON:    `{"balance_infos":[{"currency":"CNY","total_balance":"+Inf"}]}`,
			usdExchangeRate: 7.3,
			wantErrContains: "CNY balance must be finite",
		},
		{
			name:            "rejects negative CNY balance",
			responseJSON:    `{"balance_infos":[{"currency":"CNY","total_balance":"-7.30"}]}`,
			usdExchangeRate: 7.3,
			wantErrContains: "CNY balance must be non-negative",
		},
		{
			name:            "returns error for non-positive CNY exchange rate",
			responseJSON:    `{"balance_infos":[{"currency":"CNY","total_balance":"73.00"}]}`,
			usdExchangeRate: 0,
			wantErrContains: "USD exchange rate must be greater than zero",
		},
		{
			name:            "rejects NaN CNY exchange rate",
			responseJSON:    `{"balance_infos":[{"currency":"CNY","total_balance":"73.00"}]}`,
			usdExchangeRate: math.NaN(),
			wantErrContains: "USD exchange rate must be finite",
		},
		{
			name:            "rejects positive infinity CNY exchange rate",
			responseJSON:    `{"balance_infos":[{"currency":"CNY","total_balance":"73.00"}]}`,
			usdExchangeRate: math.Inf(1),
			wantErrContains: "USD exchange rate must be finite",
		},
		{
			name:            "rejects CNY conversion overflow",
			responseJSON:    `{"balance_infos":[{"currency":"CNY","total_balance":"1.7976931348623157e+308"}]}`,
			usdExchangeRate: math.SmallestNonzeroFloat64,
			wantErrContains: "converted USD balance must be finite",
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			var response DeepSeekUsageResponse
			require.NoError(t, common.Unmarshal([]byte(test.responseJSON), &response))

			balance, err := getDeepSeekBalanceUSD(response, test.usdExchangeRate)
			if test.wantErrContains != "" {
				require.Error(t, err)
				assert.Contains(t, err.Error(), test.wantErrContains)
				return
			}

			require.NoError(t, err)
			assert.InDelta(t, test.want, balance, 1e-12)
		})
	}
}

func TestUpdateChannelNewAPIBalanceUsesTheSmallerRemainingQuota(t *testing.T) {
	for _, tc := range []struct {
		name    string
		usage   string
		want    float64
		wantErr string
	}{
		{name: "user quota below the key quota", usage: `{"code":true,"data":{"total_available":2000000,"unlimited_quota":false,"user_quota":{"total_available":500000}}}`, want: 0.5},
		{name: "key quota below the user quota", usage: `{"code":true,"data":{"total_available":500000,"unlimited_quota":false,"user_quota":{"total_available":2000000}}}`, want: 0.5},
		{name: "unlimited key uses the user quota", usage: `{"code":true,"data":{"total_available":0,"unlimited_quota":true,"user_quota":{"total_available":3000000}}}`, want: 3},
		{name: "key quota alone without user quota", usage: `{"code":true,"data":{"total_available":1500000,"unlimited_quota":false}}`, want: 1.5},
		{name: "unlimited key without user quota", usage: `{"code":true,"data":{"total_available":0,"unlimited_quota":true}}`, wantErr: "Allow querying user quota"},
		{name: "upstream rejects the key", usage: `{"success":false,"message":"invalid token"}`, wantErr: "invalid token"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			setupSub2APIBalanceTest(t)
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/api/usage/token/":
					assert.Equal(t, "Bearer sk-upstream", r.Header.Get("Authorization"))
					_, _ = w.Write([]byte(tc.usage))
				case "/api/status":
					assert.Empty(t, r.Header.Get("Authorization"), "the key is not sent to the public status endpoint")
					_, _ = w.Write([]byte(`{"success":true,"data":{"quota_per_unit":1000000}}`))
				default:
					http.NotFound(w, r)
				}
			}))
			defer server.Close()
			baseURL := server.URL + "/"
			channel := &model.Channel{Type: constant.ChannelTypeNewAPI, BaseURL: &baseURL, Key: "sk-upstream", Name: "new-api-upstream"}
			require.NoError(t, model.DB.Create(channel).Error)

			result, err := updateChannelBalance(channel)
			if tc.wantErr != "" {
				require.ErrorContains(t, err, tc.wantErr)
				return
			}
			require.NoError(t, err)
			assert.InDelta(t, tc.want, result.Balance, 1e-9)
			assert.InDelta(t, tc.want, channel.Balance, 1e-9)
		})
	}
}

func TestSiliconFlowConfiguredBalanceCurrency(t *testing.T) {
	setupSub2APIBalanceTest(t)
	originalRate := operation_setting.USDExchangeRate
	t.Cleanup(func() { operation_setting.USDExchangeRate = originalRate })
	for _, tc := range []struct {
		data       string
		rate, want float64
		invalid    bool
	}{
		{`{"totalBalance":"14","currency":"CNY"}`, 7, 2, false},
		{`{"totalBalance":2.5,"currency":"USD","id":99}`, 7, 2.5, false},
		{`{"totalBalance":"0"}`, 7, 0, false},
		{`{"totalBalance":"14","currency":"CNY"}`, 0, 0, true},
		{`{"balance":"1.2"}`, 7, 0, true},
	} {
		operation_setting.USDExchangeRate = tc.rate
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			assert.Equal(t, "/proxy/v1/user/info", r.URL.Path)
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"code":20000,"data":` + tc.data + "}"))
		}))
		t.Cleanup(server.Close)
		base := server.URL + "/proxy/v1/"
		ch := &model.Channel{Type: constant.ChannelTypeSiliconFlow, Name: "balance", BaseURL: &base, Key: "fixture", Balance: 8}
		require.NoError(t, model.DB.Create(ch).Error)
		got, err := updateStandardChannelBalance(ch)
		if tc.invalid {
			require.Error(t, err)
		} else {
			require.NoError(t, err)
			assert.Equal(t, tc.want, got)
		}
		var saved model.Channel
		require.NoError(t, model.DB.First(&saved, ch.Id).Error)
		if tc.invalid {
			assert.Equal(t, 8.0, saved.Balance)
		} else {
			assert.Equal(t, tc.want, saved.Balance)
		}
	}
}

type miniMaxTransport func(*http.Request) (*http.Response, error)

func (f miniMaxTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestMiniMaxRegionalBalance(t *testing.T) {
	db, dialect := openTaskDialectDatabase(t, &model.Channel{})
	oldDB, oldMain, oldLog := model.DB, common.MainDatabaseType(), common.LogDatabaseType()
	model.DB = db
	common.SetDatabaseTypes(dialect, dialect)
	t.Cleanup(func() { model.DB = oldDB; common.SetDatabaseTypes(oldMain, oldLog) })
	old := operation_setting.USDExchangeRate
	operation_setting.USDExchangeRate = 7
	t.Cleanup(func() { operation_setting.USDExchangeRate = old })
	custom := "https://custom.invalid"
	ch := model.Channel{Type: constant.ChannelTypeMiniMax, BaseURL: &custom, Key: "ordinary", Name: "Example"}
	require.NoError(t, model.DB.Create(&ch).Error)
	cfg := model.MiniMaxBalanceConfig{Region: "cn", IntervalMinutes: 8}
	require.NoError(t, model.SaveMiniMaxBalanceConfig(ch.Id, cfg, "admin-test", false))
	stored, err := model.GetChannelById(ch.Id, true)
	require.NoError(t, err)
	assert.NotContains(t, stored.MiniMaxMonitor, "admin-test")
	assert.Equal(t, "ordinary", stored.Key)
	public, err := common.Marshal(stored)
	require.NoError(t, err)
	assert.NotContains(t, string(public), "encrypted")
	duplicate := *stored
	duplicate.Id = 0
	require.NoError(t, db.Create(&duplicate).Error)
	copied, err := model.GetMiniMaxBalanceConfig(duplicate.Id)
	require.NoError(t, err)
	assert.False(t, copied.Configured, "a copied channel does not inherit the Admin Key")
	due, err := model.DueMiniMaxBalanceIDs(common.GetTimestamp())
	require.NoError(t, err)
	assert.Equal(t, []int{ch.Id}, due)
	client := *miniMaxClient
	client.Transport = miniMaxTransport(func(req *http.Request) (*http.Response, error) {
		assert.Equal(t, "https://api.minimax.cn/v1/admin/balance", req.URL.String())
		assert.Equal(t, "Bearer admin-test", req.Header.Get("Authorization"))
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"available_amount":"70.00","currency":"CNY"}`))}, nil
	})
	result, err := queryMiniMaxBalance(t.Context(), ch.Id, true, &client)
	require.NoError(t, err)
	require.NotNil(t, result.Detail)
	assert.Equal(t, 10.0, result.Balance)
	assert.Equal(t, 70.0, *result.Detail.Amount)
	due, err = model.DueMiniMaxBalanceIDs(common.GetTimestamp())
	require.NoError(t, err)
	assert.Empty(t, due)
	cfg.IntervalMinutes = 0
	require.NoError(t, model.SaveMiniMaxBalanceConfig(ch.Id, cfg, "", false))
	due, err = model.DueMiniMaxBalanceIDs(common.GetTimestamp() + 3600)
	require.NoError(t, err)
	assert.Empty(t, due)
	skipped, err := model.StartMiniMaxBalanceQuery(ch.Id, true)
	require.NoError(t, err)
	assert.Nil(t, skipped)
	oldClient := miniMaxClient
	miniMaxClient = &client
	t.Cleanup(func() { miniMaxClient = oldClient })
	report := func(int, int) {}
	automatic, err := updateAllChannelsBalance(t.Context(), false, report)
	require.NoError(t, err)
	assert.Zero(t, automatic.Queried, "global schedule must not run manual-only checks")
	manual, err := updateAllChannelsBalance(t.Context(), true, report)
	require.NoError(t, err)
	assert.Equal(t, 1, manual.Queried)
	pending, err := model.StartMiniMaxBalanceQuery(ch.Id, false)
	require.NoError(t, err)
	latest, err := model.StartMiniMaxBalanceQuery(ch.Id, false)
	require.NoError(t, err)
	_, _, err = latest.Save(20, 20/7.0, "CNY")
	require.NoError(t, err)
	_, _, err = pending.Save(1, 1/7.0, "CNY")
	require.Error(t, err)
	cfg.Region = "global"
	require.Error(t, model.SaveMiniMaxBalanceConfig(ch.Id, cfg, "", false))
	threshold := 4.0
	cfg.AlertBelow = &threshold
	require.NoError(t, model.SaveMiniMaxBalanceConfig(ch.Id, cfg, "admin-global", false))
	for _, tc := range []struct {
		amount float64
		alert  bool
	}{{1, true}, {2, false}, {9, false}, {3, true}} {
		query, err := model.StartMiniMaxBalanceQuery(ch.Id, false)
		require.NoError(t, err)
		_, notify, err := query.Save(tc.amount, tc.amount, "USD")
		require.NoError(t, err)
		assert.Equal(t, tc.alert, notify)
	}
	client.Transport = miniMaxTransport(func(req *http.Request) (*http.Response, error) {
		assert.Equal(t, "api.minimax.io", req.URL.Host)
		return &http.Response{StatusCode: 302, Header: http.Header{"Location": []string{custom}}, Body: io.NopCloser(strings.NewReader("admin-global"))}, nil
	})
	_, err = queryMiniMaxBalance(t.Context(), ch.Id, false, &client)
	require.Error(t, err)
	assert.NotContains(t, err.Error(), "admin-global")
	require.NoError(t, model.SaveMiniMaxBalanceConfig(ch.Id, cfg, "", true))
	_, err = model.StartMiniMaxBalanceQuery(ch.Id, false)
	require.Error(t, err)
}
