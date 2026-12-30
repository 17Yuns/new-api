package model

import (
	"errors"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func registerQueryHook(t *testing.T, name string, hook func(db *gorm.DB)) {
	t.Helper()
	require.NoError(t, DB.Callback().Query().After("gorm:query").Register(name, hook))
	t.Cleanup(func() { require.NoError(t, DB.Callback().Query().Remove(name)) })
}

// An enabled channel lists a group with no abilities rows, as after a failed
// abilities write or a direct table edit.
func TestInitChannelCacheRoutesGroupMissingFromAbilities(t *testing.T) {
	resetPricingEndpointTestTables(t)
	require.NoError(t, DB.Create(&Channel{
		Id: 1, Key: "k", Status: common.ChannelStatusEnabled,
		Name: "c1", Group: "default,extra", Models: "m",
	}).Error)
	insertPricingEndpointAbility(t, 1, "m")

	require.NotPanics(t, InitChannelCache)

	assert.True(t, IsChannelEnabledForGroupModel("default", "m", 1))
	assert.True(t, IsChannelEnabledForGroupModel("extra", "m", 1))
}

// Channel 1 is the only channel of group "solo". A regular Channel.Update moves
// it to "default" after the reload reads channels and before it reads
// abilities, so "solo" is missing from the abilities it reads.
func TestInitChannelCacheGroupMovedBetweenReads(t *testing.T) {
	resetPricingEndpointTestTables(t)
	ch := &Channel{Id: 1, Key: "k", Status: common.ChannelStatusEnabled, Name: "c1", Group: "solo", Models: "m"}
	require.NoError(t, ch.Insert())
	InitChannelCache()
	require.True(t, IsChannelEnabledForGroupModel("solo", "m", 1))

	moved := false
	registerQueryHook(t, "test:move_between_reads", func(db *gorm.DB) {
		if _, ok := db.Statement.Dest.(*[]*Channel); ok && !moved {
			moved = true
			require.NoError(t, (&Channel{Id: 1, Group: "default"}).Update())
		}
	})

	require.NotPanics(t, InitChannelCache)
	require.True(t, moved)
	// This reload read channel 1 before the move.
	assert.True(t, IsChannelEnabledForGroupModel("solo", "m", 1))

	InitChannelCache()
	assert.False(t, IsChannelEnabledForGroupModel("solo", "m", 1))
	assert.True(t, IsChannelEnabledForGroupModel("default", "m", 1))
}

func TestInitChannelCacheRoutesWhenAbilitiesQueryFails(t *testing.T) {
	resetPricingEndpointTestTables(t)
	ch := &Channel{Id: 1, Key: "k", Status: common.ChannelStatusEnabled, Name: "c1", Group: "default", Models: "m"}
	require.NoError(t, ch.Insert())

	failed := false
	require.NoError(t, DB.Callback().Query().Before("gorm:query").Register("test:fail_abilities", func(db *gorm.DB) {
		if _, ok := db.Statement.Dest.(*[]*Ability); ok {
			failed = true
			_ = db.AddError(errors.New("abilities read failed"))
		}
	}))
	t.Cleanup(func() { require.NoError(t, DB.Callback().Query().Remove("test:fail_abilities")) })

	require.NotPanics(t, InitChannelCache)
	require.True(t, failed)
	assert.True(t, IsChannelEnabledForGroupModel("default", "m", 1))
}

func TestInitChannelCacheKeepsCacheWhenChannelsQueryFails(t *testing.T) {
	resetPricingEndpointTestTables(t)
	ch := &Channel{Id: 1, Key: "k", Status: common.ChannelStatusEnabled, Name: "c1", Group: "default", Models: "m"}
	require.NoError(t, ch.Insert())
	InitChannelCache()
	require.True(t, IsChannelEnabledForGroupModel("default", "m", 1))

	failed := false
	require.NoError(t, DB.Callback().Query().Before("gorm:query").Register("test:fail_channels", func(db *gorm.DB) {
		if _, ok := db.Statement.Dest.(*[]*Channel); ok {
			failed = true
			_ = db.AddError(errors.New("channels read failed"))
		}
	}))
	t.Cleanup(func() { require.NoError(t, DB.Callback().Query().Remove("test:fail_channels")) })

	require.NotPanics(t, InitChannelCache)
	require.True(t, failed)
	assert.True(t, IsChannelEnabledForGroupModel("default", "m", 1))
}

func TestChannelWeightAndPriorityWithAndWithoutCache(t *testing.T) {
	resetPricingEndpointTestTables(t)
	for i, tc := range []struct {
		priority int64
		weight   uint
	}{{2, 0}, {2, 1}, {1, 0}} {
		channel := Channel{Id: i + 1, Name: "candidate", Key: "fixture", Group: "default", Models: "test-weight", Status: common.ChannelStatusEnabled, Priority: &tc.priority, Weight: &tc.weight}
		require.NoError(t, DB.Create(&channel).Error)
		require.NoError(t, DB.Create(&Ability{Group: "default", Model: "test-weight", ChannelId: channel.Id, Enabled: true, Priority: &tc.priority, Weight: tc.weight}).Error)
	}
	InitChannelCache()
	for _, cached := range []bool{true, false} {
		common.MemoryCacheEnabled = cached
		for retry, want := range []int{2, 3, 3} {
			channel, err := GetRandomSatisfiedChannel("default", "test-weight", retry, nil)
			require.NoError(t, err)
			require.NotNil(t, channel)
			assert.Equal(t, want, channel.Id, "cache=%t retry=%d", cached, retry)
		}
	}
	common.MemoryCacheEnabled = true
}
