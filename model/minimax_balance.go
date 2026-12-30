package model

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"math"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"gorm.io/gorm"
)

// MiniMaxBalanceConfig never contains the admin credential, even on the
// sensitive channel read API. Interval zero permits only manual refresh.
type MiniMaxBalanceConfig struct {
	Region          string   `json:"region"`
	IntervalMinutes int      `json:"interval_minutes"`
	AlertBelow      *float64 `json:"alert_below"`
	Configured      bool     `json:"configured"`
}

type miniMaxMonitor struct {
	MiniMaxBalanceConfig
	Ciphertext string `json:"encrypted"`
	LastQuery  int64  `json:"last_query"`
	QueryID    string `json:"query_id,omitempty"`
	Alerted    bool   `json:"alerted"`
}

func (m *miniMaxMonitor) load(raw string) error {
	if raw == "" {
		m.Region = "cn"
		return nil
	}
	if common.UnmarshalJsonStr(raw, m) != nil || m.Region != "cn" && m.Region != "global" {
		return common.NewMessage("Invalid MiniMax balance settings")
	}
	m.Configured = m.Ciphertext != ""
	return nil
}

func (m *miniMaxMonitor) credentialCipher(id int) (cipher.AEAD, []byte, error) {
	if common.CryptoSecret == "" {
		return nil, nil, errors.New("missing encryption secret")
	}
	key := sha256.Sum256([]byte("new-api/minimax-balance/v1/" + common.CryptoSecret))
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return nil, nil, err
	}
	gcm, err := cipher.NewGCMWithRandomNonce(block)
	return gcm, []byte(fmt.Sprintf("minimax/%d/%s", id, m.Region)), err
}

func GetMiniMaxBalanceConfig(id int) (MiniMaxBalanceConfig, error) {
	var ch Channel
	if err := DB.Select("minimax_monitor").Where("id = ? AND type = ?", id, constant.ChannelTypeMiniMax).First(&ch).Error; err != nil {
		return MiniMaxBalanceConfig{}, err
	}
	var m miniMaxMonitor
	err := m.load(ch.MiniMaxMonitor)
	return m.MiniMaxBalanceConfig, err
}

func SaveMiniMaxBalanceConfig(id int, config MiniMaxBalanceConfig, key string, remove bool) error {
	if remove && key != "" || !remove && (config.Region != "cn" && config.Region != "global" || config.IntervalMinutes < 0 || int64(config.IntervalMinutes) > math.MaxInt64/60 || strings.ContainsAny(key, "\r\n\t ") || config.AlertBelow != nil && (*config.AlertBelow < 0 || math.IsNaN(*config.AlertBelow) || math.IsInf(*config.AlertBelow, 0))) {
		return common.NewMessage("Invalid MiniMax balance settings")
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		var ch Channel
		if err := lockForUpdate(tx).Where("id = ? AND type = ?", id, constant.ChannelTypeMiniMax).First(&ch).Error; err != nil {
			return err
		}
		raw := ""
		if !remove {
			var old miniMaxMonitor
			if err := old.load(ch.MiniMaxMonitor); err != nil {
				return err
			}
			m := miniMaxMonitor{MiniMaxBalanceConfig: config, Ciphertext: old.Ciphertext}
			if key != "" {
				aead, aad, err := m.credentialCipher(id)
				if err != nil {
					return err
				}
				m.Ciphertext = base64.StdEncoding.EncodeToString(aead.Seal(nil, nil, []byte(key), aad))
			} else if old.Ciphertext == "" || old.Region != config.Region {
				return common.NewMessage("Enter a MiniMax Admin Key for this region")
			}
			m.Configured = true
			data, err := common.Marshal(m)
			if err != nil {
				return err
			}
			raw = string(data)
		}
		return tx.Table(tx.NamingStrategy.TableName("Channel")).Where("id = ?", id).UpdateColumn("minimax_monitor", raw).Error
	})
}

// MiniMaxBalanceQuery pins the credential to the channel and region in which
// it was entered. The snapshot is checked again before committing a result.
type MiniMaxBalanceQuery struct {
	MiniMaxBalanceConfig
	ChannelID  int
	Credential string `json:"-"`
	snapshot   string
}

func DueMiniMaxBalanceIDs(now int64) ([]int, error) {
	var rows []Channel
	if err := DB.Select("id", "minimax_monitor").Where("type = ? AND status = ? AND minimax_monitor <> ?", constant.ChannelTypeMiniMax, common.ChannelStatusEnabled, "").Find(&rows).Error; err != nil {
		return nil, err
	}
	var ids []int
	for _, ch := range rows {
		var m miniMaxMonitor
		if m.load(ch.MiniMaxMonitor) == nil && m.Configured && m.IntervalMinutes > 0 && (now-m.LastQuery)/60 >= int64(m.IntervalMinutes) {
			ids = append(ids, ch.Id)
		}
	}
	return ids, nil
}

func StartMiniMaxBalanceQuery(id int, scheduled bool) (*MiniMaxBalanceQuery, error) {
	var query *MiniMaxBalanceQuery
	err := DB.Transaction(func(tx *gorm.DB) error {
		var ch Channel
		if err := lockForUpdate(tx).Where("id = ? AND type = ?", id, constant.ChannelTypeMiniMax).First(&ch).Error; err != nil {
			return err
		}
		var m miniMaxMonitor
		if err := m.load(ch.MiniMaxMonitor); err != nil {
			return err
		}
		if !m.Configured {
			return common.NewMessage("Enter a MiniMax Admin Key for this region")
		}
		now := common.GetTimestamp()
		if scheduled && (ch.Status != common.ChannelStatusEnabled || m.IntervalMinutes <= 0 || (now-m.LastQuery)/60 < int64(m.IntervalMinutes)) {
			return nil
		}
		m.LastQuery = now
		// A refresh can overtake a scheduled request in the same second.
		m.QueryID = common.GetUUID()
		raw, err := common.Marshal(m)
		if err != nil {
			return err
		}
		if err = tx.Table(tx.NamingStrategy.TableName("Channel")).Where("id = ?", id).UpdateColumn("minimax_monitor", string(raw)).Error; err != nil {
			return err
		}
		query = &MiniMaxBalanceQuery{MiniMaxBalanceConfig: m.MiniMaxBalanceConfig, ChannelID: id, snapshot: string(raw)}
		return nil
	})
	if err != nil || query == nil {
		return nil, err
	}
	var m miniMaxMonitor
	if err = m.load(query.snapshot); err != nil {
		return nil, err
	}
	aead, aad, err := m.credentialCipher(id)
	if err != nil {
		return nil, err
	}
	ciphertext, err := base64.StdEncoding.DecodeString(m.Ciphertext)
	if err != nil || len(ciphertext) < aead.Overhead() {
		return nil, common.NewMessage("Invalid MiniMax balance settings")
	}
	secret, err := aead.Open(nil, nil, ciphertext, aad)
	if err != nil {
		return nil, common.NewMessage("Enter a MiniMax Admin Key for this region")
	}
	query.Credential = string(secret)
	return query, nil
}

func (q *MiniMaxBalanceQuery) Save(amount, usd float64, currency string) (*ChannelBalanceDetail, bool, error) {
	var detail ChannelBalanceDetail
	detail.Amount = &amount
	detail.Currency = currency
	notify := false
	err := DB.Transaction(func(tx *gorm.DB) error {
		var ch Channel
		if err := lockForUpdate(tx).Where("id = ? AND type = ?", q.ChannelID, constant.ChannelTypeMiniMax).First(&ch).Error; err != nil {
			return err
		}
		if ch.MiniMaxMonitor != q.snapshot {
			return common.NewMessage("MiniMax settings changed. Refresh the balance again.")
		}
		var m miniMaxMonitor
		if err := m.load(q.snapshot); err != nil {
			return err
		}
		low := q.AlertBelow != nil && amount < *q.AlertBelow
		notify = low && !m.Alerted
		m.Alerted = low
		raw, err := common.Marshal(m)
		if err != nil {
			return err
		}
		info := ch.GetOtherInfo()
		info[channelBalanceDetailKey] = detail
		ch.SetOtherInfo(info)
		return tx.Table(tx.NamingStrategy.TableName("Channel")).Where("id = ?", q.ChannelID).Updates(map[string]any{"minimax_monitor": string(raw), "balance": usd, "balance_updated_time": common.GetTimestamp(), "other_info": ch.OtherInfo}).Error
	})
	return &detail, notify, err
}
