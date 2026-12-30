package service

import (
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func setupChannelSelectAutoGroupsTest(t *testing.T) *gorm.DB {
	t.Helper()

	originalDB := model.DB
	originalMemoryCacheEnabled := common.MemoryCacheEnabled
	originalRetryTimes := common.RetryTimes
	originalAutoGroups := setting.AutoGroups2JsonString()
	originalUsableGroups := setting.UserUsableGroups2JSONString()
	originalGroupRatios := ratio_setting.GroupRatio2JSONString()
	originalMaxTokenAutoGroups := setting.GetMaxTokenAutoGroups()

	dsn := fmt.Sprintf("file:%s?mode=memory&cache=shared", strings.ReplaceAll(t.Name(), "/", "_"))
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.Channel{}, &model.Ability{}))
	model.DB = db
	common.MemoryCacheEnabled = true
	common.RetryTimes = 0

	require.NoError(t, setting.UpdateAutoGroupsByJsonString(`[]`))
	require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(`{"default":"Default","vip":"VIP"}`))
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"vip":2}`))
	require.NoError(t, setting.UpdateMaxTokenAutoGroups("2"))

	t.Cleanup(func() {
		model.DB = originalDB
		common.MemoryCacheEnabled = originalMemoryCacheEnabled
		common.RetryTimes = originalRetryTimes
		require.NoError(t, setting.UpdateAutoGroupsByJsonString(originalAutoGroups))
		require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(originalUsableGroups))
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(originalGroupRatios))
		require.NoError(t, setting.UpdateMaxTokenAutoGroups(fmt.Sprintf("%d", originalMaxTokenAutoGroups)))

		if originalMemoryCacheEnabled && originalDB != nil &&
			originalDB.Migrator().HasTable(&model.Channel{}) && originalDB.Migrator().HasTable(&model.Ability{}) {
			model.InitChannelCache()
		}
		sqlDB, err := db.DB()
		if err == nil {
			require.NoError(t, sqlDB.Close())
		}
	})

	return db
}

func createChannelSelectAutoGroupsChannel(t *testing.T, db *gorm.DB, id int, group, modelName string) {
	t.Helper()
	priority := int64(0)
	weight := uint(100)
	require.NoError(t, db.Create(&model.Channel{
		Id:       id,
		Type:     constant.ChannelTypeOpenAI,
		Key:      fmt.Sprintf("key-%d", id),
		Status:   common.ChannelStatusEnabled,
		Name:     fmt.Sprintf("channel-%d", id),
		Weight:   &weight,
		Models:   modelName,
		Group:    group,
		Priority: &priority,
	}).Error)
	require.NoError(t, db.Create(&model.Ability{
		Group:     group,
		Model:     modelName,
		ChannelId: id,
		Enabled:   true,
		Priority:  &priority,
		Weight:    weight,
	}).Error)
}

func TestCacheGetRandomSatisfiedChannelUsesTokenAutoGroupsWhenGlobalAutoIsEmpty(t *testing.T) {
	db := setupChannelSelectAutoGroupsTest(t)
	const modelName = "auto-groups-runtime-model"
	createChannelSelectAutoGroupsChannel(t, db, 2101, "vip", modelName)
	createChannelSelectAutoGroupsChannel(t, db, 2102, "default", modelName)
	model.InitChannelCache()

	gin.SetMode(gin.TestMode)
	ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
	common.SetContextKey(ctx, constant.ContextKeyUserGroup, "default")
	common.SetContextKey(ctx, constant.ContextKeyTokenAutoGroups, []string{"vip", "default"})
	common.SetContextKey(ctx, constant.ContextKeyTokenCrossGroupRetry, true)

	retry := 0
	param := &RetryParam{
		Ctx:         ctx,
		TokenGroup:  "auto",
		ModelName:   modelName,
		RequestPath: "/v1/chat/completions",
		Retry:       &retry,
	}

	first, selectedGroup, err := CacheGetRandomSatisfiedChannel(param)
	require.NoError(t, err)
	require.NotNil(t, first)
	assert.Equal(t, 2101, first.Id)
	assert.Equal(t, "vip", selectedGroup)
	assert.Equal(t, "vip", common.GetContextKeyString(ctx, constant.ContextKeyAutoGroup))
	assert.Empty(t, setting.GetAutoGroups(), "the selection must not depend on the global Auto list")

	param.IncreaseRetry()
	second, selectedGroup, err := CacheGetRandomSatisfiedChannel(param)
	require.NoError(t, err)
	require.NotNil(t, second)
	assert.Equal(t, 2102, second.Id)
	assert.Equal(t, "default", selectedGroup)
	assert.Equal(t, "default", common.GetContextKeyString(ctx, constant.ContextKeyAutoGroup))
}

func TestSchedulingDoesNotResetBudgetAcrossGroups(t *testing.T) {
	db := setupChannelSelectAutoGroupsTest(t)
	const name = "scheduled-chat"
	createChannelSelectAutoGroupsChannel(t, db, 8101, "vip", name)
	createChannelSelectAutoGroupsChannel(t, db, 8102, "default", name)
	model.InitChannelCache()
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	common.SetContextKey(c, constant.ContextKeyUserGroup, "default")
	common.SetContextKey(c, constant.ContextKeyTokenAutoGroups, []string{"vip", "default"})
	common.SetContextKey(c, constant.ContextKeyTokenCrossGroupRetry, true)
	snapshot, err := model.BuildRequestPolicy(map[string]string{"SchedulingPolicies": `[{"name":"a","models":["scheduled-chat"],"attempts":3,"same_channel_retries":1,"switch_codes":"429"}]`})
	require.NoError(t, err)
	RequestPolicy(c).snapshot = snapshot
	r := &RetryParam{Ctx: c, ModelName: name, TokenGroup: "auto"}
	r.BindSchedule("auto")
	for i, id := range []int{8101, 8101, 8102} {
		require.True(t, r.CanAttempt())
		ch, _, err := CacheGetRandomSatisfiedChannel(r)
		require.NoError(t, err)
		require.NotNil(t, ch)
		assert.Equal(t, id, ch.Id)
		r.Attempt++
		decision := r.PlanRetry(ch.Id, []int{500, 429, 500}[i], PolicyDecision{Action: "retry"}, false, false)
		assert.Equal(t, []string{"same_channel", "switch_channel", "attempt_budget_exhausted"}[i], decision.Reason)
		r.IncreaseRetry()
	}
	assert.False(t, r.CanAttempt())
	r = &RetryParam{Ctx: c, ModelName: name, TokenGroup: "default", Attempt: 1}
	r.BindSchedule("default")
	assert.Equal(t, "stop", r.PlanRetry(8102, 400, PolicyDecision{}, true, true).Action)
	assert.Equal(t, "retry", r.PlanRetry(8102, 400, PolicyDecision{}, true, false).Action)
	assert.Equal(t, "stop", r.PlanRetry(8102, 400, PolicyDecision{}, true, false).Action)
}

func TestScheduledAutoGroupRetryBindsActualGroup(t *testing.T) {
	db := setupChannelSelectAutoGroupsTest(t)
	const name = "scheduled-group-retry"
	createChannelSelectAutoGroupsChannel(t, db, 8201, "vip", name)
	createChannelSelectAutoGroupsChannel(t, db, 8202, "default", name)
	createChannelSelectAutoGroupsChannel(t, db, 8203, "default", name)
	require.NoError(t, db.Model(&model.Channel{}).Where("id = ?", 8203).Update("priority", 10).Error)
	model.InitChannelCache()
	snapshot, err := model.BuildRequestPolicy(map[string]string{"SchedulingPolicies": `[
		{"name":"first","models":["scheduled-group-retry"],"attempts":4,"session_affinity":"prefer"},
		{"name":"second","overrides":[{"model":"scheduled-group-retry","group":"default"}],"attempts":3,"session_affinity":"strict"}
	]`})
	require.NoError(t, err)
	request := func() *gin.Context {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest("POST", "/v1/chat/completions", nil)
		c.Request.Header.Set("X-Session-Id", t.Name())
		common.SetContextKey(c, constant.ContextKeyUserGroup, "default")
		common.SetContextKey(c, constant.ContextKeyTokenAutoGroups, []string{"vip", "default"})
		common.SetContextKey(c, constant.ContextKeyTokenCrossGroupRetry, true)
		RequestPolicy(c).snapshot = snapshot
		t.Cleanup(func() { common.CleanupBodyStorage(c); ClearCurrentChannelAffinityCache(c) })
		return c
	}
	seed := request()
	_, found := GetPreferredChannelByAffinity(seed, name, "default")
	require.False(t, found)
	RecordChannelAffinity(seed, 8202)
	c := request()
	ch, g, selectErr := SelectChannelForRequest(c, name, &RetryParam{Ctx: c, ModelName: name, TokenGroup: "auto"})
	require.Nil(t, selectErr)
	require.NotNil(t, ch)
	assert.Equal(t, 8201, ch.Id)
	assert.Equal(t, "vip", g)
	retry := &RetryParam{Ctx: c, ModelName: name, TokenGroup: "auto", Attempt: 1}
	retry.BindSchedule(g)
	require.Equal(t, "retry", retry.PlanRetry(ch.Id, 503, PolicyDecision{Action: "retry"}, false, false).Action)
	retry.IncreaseRetry()
	ch, g, err = CacheGetRandomSatisfiedChannel(retry)
	require.NoError(t, err)
	require.NotNil(t, ch)
	assert.Equal(t, "default", g)
	assert.Equal(t, 8202, ch.Id, "the binding beats the higher priority channel in the second group")
	retry.BindSchedule(g)
	retry.Attempt++
	assert.Equal(t, 1, retry.Remaining())
	assert.Equal(t, "strict_session", retry.PlanRetry(ch.Id, 503, PolicyDecision{Action: "retry"}, false, false).Reason)
	c.Set("channel_id", ch.Id)
	RequestPolicy(c).BeginAttempt(ch, g)
	MarkRequestPolicySuccess(c, nil)
	RecordChannelAffinity(c, 8201)
	_, found = GetPreferredChannelByAffinity(request(), name, "vip")
	assert.False(t, found)
	id, found := GetPreferredChannelByAffinity(request(), name, "default")
	require.True(t, found)
	assert.Equal(t, 8202, id)
}
