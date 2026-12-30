package model

import (
	"errors"
	"math"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
)

type scheduleBinding struct {
	Model string `json:"model"`
	Group string `json:"group"`
}

// SchedulingPolicy is immutable once published in the request-policy snapshot.
type SchedulingPolicy struct {
	Name               string            `json:"name"`
	Models             []string          `json:"models"`
	Overrides          []scheduleBinding `json:"overrides"`
	Attempts           int               `json:"attempts"`
	SameChannelRetries int               `json:"same_channel_retries"`
	SwitchCodes        string            `json:"switch_codes"`
	CacheAffinity      string            `json:"cache_affinity"`
	SessionAffinity    string            `json:"session_affinity"`
	TTLSeconds         int               `json:"ttl_seconds"`
	Heartbeat          string            `json:"heartbeat"`
	DelaySeconds       int               `json:"delay_seconds"`
	IntervalSeconds    int               `json:"interval_seconds"`
	Usage              string            `json:"usage"`
	switchRanges       []operation_setting.StatusCodeRange
}

func (s *RequestPolicySnapshot) HasSchedules() bool {
	return len(s.routes) != 0
}

func (s *RequestPolicySnapshot) Schedule(model, group string) *SchedulingPolicy {
	if p := s.routes[scheduleBinding{model, group}]; p != nil {
		return p
	}
	return s.routes[scheduleBinding{Model: model}]
}

func (p *SchedulingPolicy) SwitchImmediately(status int) bool {
	return p != nil && slices.ContainsFunc(p.switchRanges, func(r operation_setting.StatusCodeRange) bool { return r.Start <= status && status <= r.End })
}

func (s *RequestPolicySnapshot) loadSchedulingPolicies(raw string) error {
	var policies []SchedulingPolicy
	if err := common.UnmarshalJsonStr(raw, &policies); err != nil || policies == nil {
		return errors.New("Invalid scheduling policies")
	}
	s.routes = make(map[scheduleBinding]*SchedulingPolicy)
	names := map[string]bool{}
	for i := range policies {
		p := &policies[i]
		p.Name = strings.TrimSpace(p.Name)
		if p.Name == "" || names[p.Name] {
			return errors.New("Each scheduling policy needs a unique name")
		}
		names[p.Name] = true
		if p.Attempts < 1 || p.Attempts == math.MaxInt || p.SameChannelRetries < 0 || p.SameChannelRetries >= p.Attempts {
			return errors.New("Channel retries must be fewer than total attempts")
		}
		for _, mode := range []string{p.CacheAffinity, p.SessionAffinity} {
			switch mode {
			case "", "inherit", "prefer", "strict", "off":
			default:
				return errors.New("Invalid affinity mode")
			}
		}
		for _, seconds := range []int{p.TTLSeconds, p.DelaySeconds, p.IntervalSeconds} {
			if seconds < 0 || int64(seconds) > int64(math.MaxInt64/time.Second) {
				return errors.New("Invalid scheduling duration")
			}
		}
		switch p.Heartbeat {
		case "", "off", "inherit":
		case "immediate", "delayed":
			if p.IntervalSeconds <= 0 || (p.Heartbeat == "delayed" && p.DelaySeconds <= 0) {
				return errors.New("Set positive heartbeat times")
			}
		default:
			return errors.New("Invalid heartbeat mode")
		}
		switch p.Usage {
		case "", "include", "omit", "upstream":
		default:
			return errors.New("Invalid usage mode")
		}
		ranges, err := operation_setting.ParseHTTPStatusCodeRanges(p.SwitchCodes)
		if err != nil {
			return err
		}
		p.switchRanges = ranges
		for _, name := range p.Models {
			k := scheduleBinding{Model: strings.TrimSpace(name)}
			if k.Model == "" || s.routes[k] != nil {
				return errors.New("A model can have only one default policy")
			}
			s.routes[k] = p
		}
		for _, binding := range p.Overrides {
			k := scheduleBinding{strings.TrimSpace(binding.Model), strings.TrimSpace(binding.Group)}
			if k.Model == "" || k.Group == "" || k.Group == "auto" || s.routes[k] != nil {
				return errors.New("Each pricing group and model pair needs a unique policy")
			}
			s.routes[k] = p
		}
	}
	return nil
}
