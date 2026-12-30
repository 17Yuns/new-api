package service

import (
	"errors"
	"fmt"
	"net/http"
	"slices"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/gin-gonic/gin"
)

func GetChannelConstraints(c *gin.Context) *dto.ChannelConstraints {
	if c == nil {
		return &dto.ChannelConstraints{}
	}
	if existing, ok := common.GetContextKeyType[*dto.ChannelConstraints](c, constant.ContextKeyChannelConstraints); ok && existing != nil {
		return existing
	}
	constraints := &dto.ChannelConstraints{}
	common.SetContextKey(c, constant.ContextKeyChannelConstraints, constraints)
	return constraints
}

func AppendTaskPluginIdentityFilter(c *gin.Context, pluginKey string) {
	if c == nil {
		return
	}
	channelTypes, pluginKeys := pinnedTaskPluginIdentities(c, pluginKey)
	filter := dto.ChannelFilter{
		Kind:                   dto.FilterTaskPluginIdentity,
		TaskPluginKey:          pluginKey,
		TaskPluginChannelTypes: channelTypes,
		TaskPluginKeys:         pluginKeys,
	}
	if c.Request != nil && c.Request.URL != nil {
		// An ordinary request may run on a plugin channel whose relay routes serve its path.
		filter.RequestPath = common.NormalizeRelayPath(c.Request.URL.Path)
	}
	GetChannelConstraints(c).AddFilter(filter)
}

type RetryParam struct {
	Ctx            *gin.Context
	TokenGroup     string
	ModelName      string
	RequestPath    string
	Retry          *int
	resetNextTry   bool
	Schedule       *model.SchedulingPolicy
	MaxAttempts    int
	Attempt        int
	sameID         int
	sameRetries    int
	summaryRetried bool
	excluded       []int
}

// BindSchedule keeps the total budget independent of the priority cursor,
// which may return to zero when an auto token moves to another group.
func (p *RetryParam) BindSchedule(group string) {
	if group == "auto" || group == "" {
		if selected := common.GetContextKeyString(p.Ctx, constant.ContextKeyAutoGroup); selected != "" {
			group = selected
		}
	}
	p.Schedule = RequestPolicy(p.Ctx).Schedule(p.ModelName, group)
	RequestPolicy(p.Ctx).allowSameRetry = p.Schedule != nil && p.Schedule.SameChannelRetries > 0
	if p.Schedule != nil && (p.MaxAttempts == 0 || p.MaxAttempts > p.Schedule.Attempts) {
		p.MaxAttempts = p.Schedule.Attempts
	}
}

func (p *RetryParam) CanAttempt() bool {
	if p.MaxAttempts > 0 {
		return p.Attempt < p.MaxAttempts
	}
	return p.GetRetry() <= common.RetryTimes
}

func (p *RetryParam) Remaining() int {
	if p.MaxAttempts > 0 {
		return p.MaxAttempts - p.Attempt
	}
	return common.RetryTimes - p.GetRetry()
}

// PlanRetry applies the channel rule only after the protocol and request
// policy agreed a retry is safe. Conversion retries share the same budget.
func (p *RetryParam) PlanRetry(channelID, status int, decision PolicyDecision, summaryRejected bool, output bool) PolicyDecision {
	stop := PolicyDecision{Action: "stop", Reason: "attempt_budget_exhausted", Source: "scheduling_policy"}
	if output {
		stop.Reason = "response_started"
		return stop
	}
	if p.summaryRetried {
		stop.Reason = "reasoning_summary_format"
		return stop
	}
	if summaryRejected {
		if p.Remaining() <= 0 || GetChannelConstraints(p.Ctx).SuppressesRetry() {
			return stop
		}
		p.summaryRetried = true
		p.sameID = channelID
		return PolicyDecision{Action: "retry", Reason: "reasoning_summary_format", Source: "scheduling_policy"}
	}
	if p.MaxAttempts > 0 && p.Remaining() <= 0 {
		return stop
	}
	if p.Schedule == nil {
		return decision
	}
	if decision.Reason == "status_not_retryable" && status != http.StatusRequestTimeout && p.Schedule.SwitchImmediately(status) {
		decision.Action = "retry"
	}
	if decision.Action != "retry" {
		return decision
	}
	if decision.Reason != "channel_at_capacity" && p.sameRetries < p.Schedule.SameChannelRetries && !p.Schedule.SwitchImmediately(status) {
		p.sameRetries++
		p.sameID = channelID
		return PolicyDecision{Action: "retry", Reason: "same_channel", Source: "scheduling_policy"}
	}
	if _, pinned, _ := GetChannelConstraints(p.Ctx).ResolvedPin(); pinned || ShouldSkipRetryAfterChannelAffinityFailure(p.Ctx) {
		stop.Reason = "strict_session"
		if pinned {
			stop.Reason = "pinned_channel"
		}
		return stop
	}
	p.excluded = append(p.excluded, channelID)
	p.sameRetries = 0
	return PolicyDecision{Action: "retry", Reason: "switch_channel", Source: "scheduling_policy"}
}

// SwitchBusyChannel never changes the selected funding source or retries
// an account limit. This local rejection must not penalize upstream health.
func (p *RetryParam) SwitchBusyChannel(channelID int, apiErr *types.NewAPIError) bool {
	if p.Schedule == nil || apiErr == nil || apiErr.GetErrorCode() != ChannelAtCapacity {
		return false
	}
	decision := p.PlanRetry(channelID, apiErr.StatusCode, PolicyDecision{Action: "retry", Reason: "channel_at_capacity"}, false, false)
	RequestPolicy(p.Ctx).AddEvent(PolicyEvent{ChannelID: channelID, Status: apiErr.StatusCode, ErrorCode: string(ChannelAtCapacity), ErrorSource: "local", Decision: decision})
	return decision.Action == "retry"
}

func (p *RetryParam) GetRetry() int {
	if p.Retry == nil {
		return 0
	}
	return *p.Retry
}

func (p *RetryParam) SetRetry(retry int) {
	p.Retry = &retry
}

func (p *RetryParam) IncreaseRetry() {
	if p.resetNextTry {
		p.resetNextTry = false
		return
	}
	if p.Retry == nil {
		p.Retry = new(int)
	}
	*p.Retry++
}

func (p *RetryParam) ResetRetryNextTry() {
	p.resetNextTry = true
}

var errAutoGroupsAllLocked = errors.New("all auto groups are locked by access rules")
var errStrictSessionUnavailable = errors.New("strict_session_binding_unavailable")

func (p *RetryParam) preferredChannel(group string, eligible []string, filters []dto.ChannelFilter) (*model.Channel, string, error) {
	id, found := GetPreferredChannelByAffinity(p.Ctx, p.ModelName, group)
	if !found {
		return nil, group, nil
	}
	preferred, err := model.CacheGetChannel(id)
	if err == nil && preferred != nil && preferred.Status == common.ChannelStatusEnabled {
		if ok, _ := model.ChannelSatisfiesFilters(preferred, p.ModelName, filters); ok {
			for _, g := range eligible {
				if !model.IsChannelEnabledForGroupModel(g, p.ModelName, id) {
					continue
				}
				if p.TokenGroup == "auto" {
					common.SetContextKey(p.Ctx, constant.ContextKeyAutoGroup, g)
				}
				MarkChannelAffinityUsed(p.Ctx, g, id)
				return preferred, g, nil
			}
		}
	}
	if !ShouldKeepChannelAffinityOnChannelDisabled() && !slices.Contains(p.excluded, id) {
		ClearCurrentChannelAffinityCache(p.Ctx)
	}
	if RequestPolicy(p.Ctx).SessionMode == "strict" {
		return nil, group, errStrictSessionUnavailable
	}
	return nil, group, nil
}

// CacheGetRandomSatisfiedChannel uses a separate priority cursor for each
// auto group. Explicit policies share one attempt budget across those groups.
func CacheGetRandomSatisfiedChannel(param *RetryParam) (*model.Channel, string, error) {
	filters := GetChannelConstraints(param.Ctx).Filters
	if param.sameID > 0 {
		id := param.sameID
		param.sameID = 0
		group := param.TokenGroup
		if group == "auto" {
			group = common.GetContextKeyString(param.Ctx, constant.ContextKeyAutoGroup)
		}
		ch, err := model.CacheGetChannel(id)
		if err != nil || ch == nil || ch.Status != common.ChannelStatusEnabled {
			return nil, group, err
		}
		if ok, _ := model.ChannelSatisfiesFilters(ch, param.ModelName, filters); !ok {
			return nil, group, nil
		}
		if _, pinned, _ := GetChannelConstraints(param.Ctx).ResolvedPin(); !pinned && !model.IsChannelEnabledForGroupModel(group, param.ModelName, id) {
			return nil, group, nil
		}
		return ch, group, nil
	}
	if len(param.excluded) > 0 {
		filters = append(filters[:len(filters):len(filters)], dto.ChannelFilter{Kind: dto.FilterExcludedChannels, ExcludedIDs: param.excluded})
	}
	state := RequestPolicy(param.Ctx)
	cursor := &state.priorityCursor
	first := param.Attempt == 0 && param.GetRetry() == 0
	affinityRetryOffset := param.Ctx.GetInt(ginKeyChannelAffinityRetryOffset)

	if param.TokenGroup == "auto" {
		userGroup := common.GetContextKeyString(param.Ctx, constant.ContextKeyUserGroup)
		autoGroups, lockedOrder, _ := GetRequestAutoGroupsWithLocked(param.Ctx, userGroup)
		if len(autoGroups) == 0 {
			if len(lockedOrder) > 0 {
				return nil, param.TokenGroup, errAutoGroupsAllLocked
			}
			return nil, param.TokenGroup, errors.New("auto groups is not enabled")
		}

		// startGroupIndex: the group index to start searching from
		// startGroupIndex: 开始搜索的分组索引
		startGroupIndex := 0
		crossGroupRetry := common.GetContextKeyBool(param.Ctx, constant.ContextKeyTokenCrossGroupRetry)

		if lastGroupIndex, exists := common.GetContextKey(param.Ctx, constant.ContextKeyAutoGroupIndex); exists {
			if idx, ok := lastGroupIndex.(int); ok {
				startGroupIndex = idx
			}
		}

		groupSchedules := state.snapshot.HasSchedules() && slices.ContainsFunc(autoGroups, func(group string) bool {
			return state.Schedule(param.ModelName, group) != nil
		})
		if first && !groupSchedules && startGroupIndex == 0 {
			if ch, group, err := param.preferredChannel("auto", autoGroups, filters); ch != nil || err != nil {
				return ch, group, err
			}
		}
		previousGroup := common.GetContextKeyString(param.Ctx, constant.ContextKeyAutoGroup)
		// A later group can still serve the model after an earlier lookup fails.
		var lookupErr error
		for i := startGroupIndex; i < len(autoGroups); i++ {
			autoGroup := autoGroups[i]
			if groupSchedules && (first || previousGroup != autoGroup) {
				// Resolve the binding where this candidate will actually run.
				// A retry into another group must not refresh the old binding.
				if ch, group, err := param.preferredChannel(autoGroup, []string{autoGroup}, filters); ch != nil || err != nil {
					common.SetContextKey(param.Ctx, constant.ContextKeyAutoGroupIndex, i)
					return ch, group, err
				}
			}
			// Calculate priorityRetry for current group
			// 计算当前分组的 priorityRetry
			groupRetry := param.GetRetry()
			// A new group starts from its highest priority without the affinity offset.
			if i > startGroupIndex {
				groupRetry = 0
			}
			priorityRetry := max(groupRetry-affinityRetryOffset, 0)
			if param.MaxAttempts > 0 {
				priorityRetry = 0
			}
			logger.LogDebug(param.Ctx, "Auto selecting group: %s, priorityRetry: %d", autoGroup, priorityRetry)

			candidate, groupErr := cursor.Next(
				autoGroup,
				param.ModelName,
				priorityRetry,
				filters,
			)
			if groupErr != nil {
				lookupErr = groupErr
			}
			if groupErr != nil || candidate == nil {
				// Current group has no available channel for this model, try next group
				// 当前分组没有该模型的可用渠道，尝试下一个分组
				logger.LogDebug(param.Ctx, "No available channel in group %s for model %s at priorityRetry %d, trying next group", autoGroup, param.ModelName, priorityRetry)
				// 重置状态以尝试下一个分组
				if param.MaxAttempts > 0 && param.Attempt > 0 && !crossGroupRetry {
					return nil, autoGroup, lookupErr
				}
				common.SetContextKey(param.Ctx, constant.ContextKeyAutoGroupIndex, i+1)
				common.SetContextKey(param.Ctx, constant.ContextKeyAutoGroupRetryIndex, 0)
				// Reset retry counter so outer loop can continue for next group
				// 重置重试计数器，以便外层循环可以为下一个分组继续
				param.SetRetry(0)
				affinityRetryOffset = 0
				param.Ctx.Set(ginKeyChannelAffinityRetryOffset, 0)
				continue
			}
			common.SetContextKey(param.Ctx, constant.ContextKeyAutoGroup, autoGroup)
			logger.LogDebug(param.Ctx, "Auto selected group: %s", autoGroup)

			// Prepare state for next retry
			// 为下一次重试准备状态
			if param.MaxAttempts == 0 && state.Schedule(param.ModelName, autoGroup) == nil && crossGroupRetry && groupRetry >= common.RetryTimes {
				// Current group has exhausted all retries, prepare to switch to next group
				// This request still uses current group, but next retry will use next group
				// 当前分组已用完所有重试次数，准备切换到下一个分组
				// 本次请求仍使用当前分组，但下次重试将使用下一个分组
				logger.LogDebug(param.Ctx, "Current group %s retries exhausted (groupRetry=%d >= RetryTimes=%d), preparing switch to next group for next retry", autoGroup, groupRetry, common.RetryTimes)
				common.SetContextKey(param.Ctx, constant.ContextKeyAutoGroupIndex, i+1)
				// Reset retry counter so outer loop can continue for next group
				// 重置重试计数器，以便外层循环可以为下一个分组继续
				param.SetRetry(0)
				param.ResetRetryNextTry()
				param.Ctx.Set(ginKeyChannelAffinityRetryOffset, 0)
			} else {
				// Stay in current group, save current state
				// 保持在当前分组，保存当前状态
				common.SetContextKey(param.Ctx, constant.ContextKeyAutoGroupIndex, i)
			}
			return candidate, autoGroup, nil
		}
		return nil, param.TokenGroup, lookupErr
	}

	if first {
		if ch, group, err := param.preferredChannel(param.TokenGroup, []string{param.TokenGroup}, filters); ch != nil || err != nil {
			return ch, group, err
		}
	}
	priority := max(param.GetRetry()-affinityRetryOffset, 0)
	if param.MaxAttempts > 0 {
		priority = 0
	}
	channel, err := cursor.Next(
		param.TokenGroup,
		param.ModelName,
		priority,
		filters,
	)
	if err != nil {
		return nil, param.TokenGroup, err
	}
	return channel, param.TokenGroup, nil
}

func pinnedTaskPluginIdentities(c *gin.Context, expected string) ([]int, []string) {
	if c == nil || expected == "" {
		return nil, nil
	}
	// A shared host endpoint and a native route several plugins declare both
	// admit a channel of any candidate.
	var generation *jsplugin.RoutingGeneration
	var candidates []*jsplugin.LoadedPlugin
	if value, exists := c.Get(jsplugin.ContextKeyPinnedEndpoint); exists {
		if pinned, ok := value.(jsplugin.PinnedEndpoint); ok && len(pinned.Candidates) > 1 {
			generation = pinned.Generation
			for _, candidate := range pinned.Candidates {
				candidates = append(candidates, candidate.Plugin)
			}
		}
	} else if value, exists := c.Get(jsplugin.ContextKeyPinnedRoute); exists {
		if pinned, ok := value.(jsplugin.PinnedRoute); ok && len(pinned.Candidates) > 1 {
			generation = pinned.Generation
			for _, candidate := range pinned.Candidates {
				candidates = append(candidates, candidate.Plugin)
			}
		}
	}
	if generation != nil {
		expectedFound := false
		channelTypes := make([]int, 0, len(candidates))
		pluginKeys := make([]string, 0, len(candidates))
		seen := make(map[int]struct{}, len(candidates))
		for _, candidate := range candidates {
			if candidate == nil {
				continue
			}
			if candidate.Meta.Key == expected {
				expectedFound = true
			}
			pluginKeys = append(pluginKeys, candidate.Meta.Key)
			for _, channelType := range candidate.Meta.ChannelTypes {
				if _, duplicate := seen[channelType]; duplicate {
					continue
				}
				seen[channelType] = struct{}{}
				channelTypes = append(channelTypes, channelType)
			}
		}
		if expectedFound {
			return channelTypes, pluginKeys
		}
	}
	value, exists := c.Get(jsplugin.ContextKeyPinnedPlugin)
	pinned, ok := value.(jsplugin.PinnedPlugin)
	if !exists || !ok || pinned.Generation == nil || pinned.Plugin == nil || pinned.Plugin.Meta.Key != expected {
		return nil, nil
	}
	channelTypes := make([]int, 0, len(pinned.Plugin.Meta.ChannelTypes))
	for _, channelType := range pinned.Plugin.Meta.ChannelTypes {
		if channelType == 0 || channelType == constant.ChannelTypeTaskPlugin {
			continue
		}
		channelTypes = append(channelTypes, channelType)
	}
	return channelTypes, []string{expected}
}

// ChannelSelectError explains why SelectChannelForRequest found no channel.
// Callers render it for their transport: the HTTP distributor localizes
// MessageID with its own helpers and the Responses WebSocket relay wraps it in
// a NewAPIError. Message is set instead of MessageID when the text is a fixed
// error code that clients match on.
type ChannelSelectError struct {
	StatusCode int
	Code       types.ErrorCode
	MessageID  string
	Params     map[string]any
	Message    string
	// FilterKind and Channel identify a candidate rejected by request filters.
	FilterKind dto.ChannelFilterKind
	Channel    *model.Channel
	// NoAvailableChannel lets the distributor log any plugins claiming the model.
	NoAvailableChannel bool
}

// SelectChannelForRequest resolves the channel for one attempt with the rules
// shared by the HTTP distributor and the Responses WebSocket relay: a pinned
// channel wins, then session affinity (first attempt only), then a random
// eligible channel; every candidate must satisfy the request's channel
// filters. The group the channel was chosen from is returned for auto-group
// callers. The caller still applies SetupContextForSelectedChannel.
func SelectChannelForRequest(c *gin.Context, modelName string, retry *RetryParam) (*model.Channel, string, *ChannelSelectError) {
	constraints := GetChannelConstraints(c)
	if pin, found, overridden := constraints.ResolvedPin(); found {
		for _, lost := range overridden {
			logger.LogWarn(c, common.LogText(
				"channel pin overridden: winning_source=%s winning_channel_id=%d overridden_source=%s overridden_channel_id=%d",
				pin.Source, pin.ChannelId, lost.Source, lost.ChannelId,
			))
		}
		channel, err := model.CacheGetChannel(pin.ChannelId)
		if err != nil {
			return nil, "", pinnedChannelUnavailable(pin, http.StatusBadRequest, i18n.MsgDistributorInvalidChannelId)
		}
		if channel.Status != common.ChannelStatusEnabled {
			return nil, "", pinnedChannelUnavailable(pin, http.StatusForbidden, i18n.MsgDistributorChannelDisabled)
		}
		if ok, kind := model.ChannelSatisfiesFilters(channel, modelName, constraints.Filters); !ok {
			return nil, "", &ChannelSelectError{
				StatusCode: http.StatusBadRequest, Code: types.ErrorCode(kind), MessageID: i18n.MsgDistributorNoAvailableChannel,
				Params:     map[string]any{"Group": common.GetContextKeyString(c, constant.ContextKeyUsingGroup), "Model": modelName},
				FilterKind: kind, Channel: channel,
			}
		}
		return channel, "", nil
	}

	usingGroup := retry.TokenGroup
	channel, selectGroup, err := CacheGetRandomSatisfiedChannel(retry)
	if errors.Is(err, errStrictSessionUnavailable) {
		return nil, selectGroup, &ChannelSelectError{StatusCode: http.StatusServiceUnavailable, Message: err.Error()}
	}
	var configured bool
	if usingGroup == "auto" && (errors.Is(err, errAutoGroupsAllLocked) || (channel == nil && err == nil)) {
		userGroup := common.GetContextKeyString(c, constant.ContextKeyUserGroup)
		unlocked, lockedOrder, lockedMap := GetRequestAutoGroupsWithLocked(c, userGroup)
		if len(unlocked) > 0 && err == nil {
			configured, err = model.IsModelConfiguredForGroups(unlocked, modelName)
		}
		if (errors.Is(err, errAutoGroupsAllLocked) || (err == nil && !configured)) && len(lockedOrder) > 0 {
			lockedTarget := ""
			for _, g := range lockedOrder {
				if ok, cfgErr := model.IsModelConfiguredForGroups([]string{g}, modelName); cfgErr == nil && ok {
					lockedTarget = g
					break
				}
			}
			if lockedTarget == "" && errors.Is(err, errAutoGroupsAllLocked) {
				lockedTarget = lockedOrder[0]
			}
			if lockedTarget != "" {
				return nil, lockedTarget, &ChannelSelectError{
					StatusCode: http.StatusForbidden,
					Code:       types.ErrorCodeAccessDenied,
					Message:    FormatGroupAccessDeniedMessage(c, lockedTarget, lockedMap[lockedTarget]),
				}
			}
		}
	} else if channel == nil && err == nil {
		configured, err = model.IsModelConfiguredForGroups([]string{usingGroup}, modelName)
	}
	if err != nil {
		showGroup := usingGroup
		if usingGroup == "auto" {
			showGroup = fmt.Sprintf("auto(%s)", selectGroup)
		}
		return nil, selectGroup, &ChannelSelectError{
			StatusCode: http.StatusServiceUnavailable, Code: types.ErrorCodeModelNotFound, MessageID: i18n.MsgDistributorGetChannelFailed,
			Params: map[string]any{"Group": showGroup, "Model": modelName, "Error": err.Error()},
		}
	}
	if channel == nil {
		status, messageID := http.StatusNotFound, i18n.MsgDistributorModelNotFound
		if configured {
			status, messageID = http.StatusServiceUnavailable, i18n.MsgDistributorNoAvailableChannel
		}
		return nil, selectGroup, &ChannelSelectError{
			StatusCode: status, Code: types.ErrorCodeModelNotFound, MessageID: messageID,
			Params: map[string]any{"Group": usingGroup, "Model": modelName}, NoAvailableChannel: true,
		}
	}
	if ok, kind := model.ChannelSatisfiesFilters(channel, modelName, constraints.Filters); !ok {
		return nil, selectGroup, &ChannelSelectError{
			StatusCode: http.StatusServiceUnavailable, Code: types.ErrorCodeModelNotFound, MessageID: i18n.MsgDistributorNoAvailableChannel,
			Params:     map[string]any{"Group": common.GetContextKeyString(c, constant.ContextKeyUsingGroup), "Model": modelName},
			FilterKind: kind, Channel: channel, NoAvailableChannel: true,
		}
	}
	return channel, selectGroup, nil
}

// Origin-task pins report a fixed code so task polling can tell a retired
// channel from a malformed request.
func pinnedChannelUnavailable(pin dto.ChannelPin, statusCode int, messageID string) *ChannelSelectError {
	if pin.Source == dto.PinSourceOriginTask {
		return &ChannelSelectError{StatusCode: http.StatusBadRequest, Code: "origin_task_channel_disabled", Message: "origin_task_channel_disabled"}
	}
	return &ChannelSelectError{StatusCode: statusCode, MessageID: messageID}
}

// AppendUsedChannel records an attempted channel in the request's channel
// trail, which the retry log and the consume log's admin_info both read.
func AppendUsedChannel(c *gin.Context, channelID int) {
	c.Set("use_channel", append(c.GetStringSlice("use_channel"), fmt.Sprintf("%d", channelID)))
}
