package model

import (
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/glebarez/sqlite"
	sqlmysql "github.com/go-sql-driver/mysql"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"gorm.io/gorm/schema"
)

// TestAuditLogSortIndexDatabaseMatrix verifies audit ordering and index migrations across supported databases.
func TestAuditLogSortIndexDatabaseMatrix(t *testing.T) {
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			var driver gorm.Dialector
			switch dialect {
			case "sqlite":
				driver = sqlite.Open(":memory:")
			case "mysql":
				dsn := os.Getenv("TEST_MYSQL_DSN")
				if dsn == "" {
					t.Skip("TEST_MYSQL_DSN is not configured")
				}
				driver = mysql.Open(dsn)
			case "postgres":
				dsn := os.Getenv("TEST_POSTGRES_DSN")
				if dsn == "" {
					t.Skip("TEST_POSTGRES_DSN is not configured")
				}
				driver = postgres.Open(dsn)
			}
			db, err := gorm.Open(driver, &gorm.Config{NamingStrategy: schema.NamingStrategy{TablePrefix: "audit_sort_test_"}})
			require.NoError(t, err)
			sqlDB, err := db.DB()
			require.NoError(t, err)
			sqlDB.SetMaxOpenConns(1)
			previousType := common.LogDatabaseType()
			common.SetLogDatabaseType(common.DatabaseType(dialect))
			t.Cleanup(func() {
				common.SetLogDatabaseType(previousType)
				assert.NoError(t, sqlDB.Close())
			})
			versionSQL := "SELECT version()"
			if dialect == "sqlite" {
				versionSQL = "SELECT sqlite_version()"
			}
			var version string
			require.NoError(t, db.Raw(versionSQL).Scan(&version).Error)
			t.Logf("database version: %s", version)
			for _, upgrade := range []bool{false, true} {
				t.Run(fmt.Sprintf("upgrade=%v", upgrade), func(t *testing.T) {
					db := db
					if dialect == "postgres" {
						db = db.Begin()
						require.NoError(t, db.Error)
						t.Cleanup(func() { assert.NoError(t, db.Rollback().Error) })
						schemaName := fmt.Sprintf("audit_sort_test_%d", time.Now().UnixNano())
						require.NoError(t, db.Exec("CREATE SCHEMA ?", clause.Table{Name: schemaName}).Error)
						require.NoError(t, db.Exec("SET LOCAL search_path TO ?", clause.Table{Name: schemaName}).Error)
					} else {
						t.Cleanup(func() { assert.NoError(t, db.Migrator().DropTable(&AuditLog{})) })
					}
					previousLogDB := LOG_DB
					LOG_DB = db
					t.Cleanup(func() { LOG_DB = previousLogDB })
					require.NoError(t, MigrateAuditLogs())
					if upgrade {
						require.NoError(t, db.Migrator().DropIndex(&AuditLog{}, "idx_audit_time_event"))
					}
					entries := []AuditLog{
						{EventId: "event-older", CreatedAt: 100, UserId: 1, ActorRole: common.RoleCommonUser},
						{EventId: "event-a", CreatedAt: 200, UserId: 1, ActorRole: common.RoleCommonUser},
						{EventId: "event-z", CreatedAt: 200, UserId: 1, ActorRole: common.RoleCommonUser},
					}
					require.NoError(t, db.Create(&entries).Error)
					originalIndexes, err := db.Migrator().GetIndexes(&AuditLog{})
					require.NoError(t, err)
					for range 2 {
						require.NoError(t, MigrateAuditLogs())
					}
					indexes, err := db.Migrator().GetIndexes(&AuditLog{})
					require.NoError(t, err)
					byName := make(map[string]gorm.Index, len(indexes))
					for _, index := range indexes {
						byName[index.Name()] = index
					}
					index, ok := byName["idx_audit_time_event"]
					require.True(t, ok, "migration must create the audit ordering index")
					var columns []string
					if dialect == "postgres" {
						// GORM's PostgreSQL GetIndexes does not preserve index key order.
						require.NoError(t, db.Raw(`
SELECT attribute.attname
FROM pg_catalog.pg_index AS index_meta
CROSS JOIN LATERAL unnest(index_meta.indkey) WITH ORDINALITY AS index_column(attnum, ordinal_position)
JOIN pg_catalog.pg_attribute AS attribute
  ON attribute.attrelid = index_meta.indrelid AND attribute.attnum = index_column.attnum
WHERE index_meta.indexrelid = to_regclass(?)
ORDER BY index_column.ordinal_position
`, index.Name()).Scan(&columns).Error)
					} else {
						columns = index.Columns()
					}
					assert.Equal(t, []string{"created_at", "event_id"}, columns)
					for _, original := range originalIndexes {
						preserved, ok := byName[original.Name()]
						require.True(t, ok, "existing index %s must remain", original.Name())
						assert.Equal(t, original.Columns(), preserved.Columns(), original.Name())
						originalUnique, originalKnown := original.Unique()
						preservedUnique, preservedKnown := preserved.Unique()
						assert.Equal(t, originalKnown, preservedKnown, original.Name())
						assert.Equal(t, originalUnique, preservedUnique, original.Name())
					}
					var stored []AuditLog
					require.NoError(t, db.Order("id").Find(&stored).Error)
					assert.Equal(t, entries, stored, "migration must preserve existing audit records")
					logs, total, err := GetAuditLogs(AuditLogFilter{}, 0, 2, common.RoleRootUser)
					require.NoError(t, err)
					assert.EqualValues(t, 3, total)
					require.Len(t, logs, 2)
					assert.Equal(t, []string{"event-z", "event-a"}, []string{logs[0].EventId, logs[1].EventId})
					logs, total, err = GetAuditLogs(AuditLogFilter{}, 2, 2, common.RoleRootUser)
					require.NoError(t, err)
					assert.EqualValues(t, 3, total)
					require.Len(t, logs, 1)
					assert.Equal(t, "event-older", logs[0].EventId)
					assert.Error(t, db.Create(&AuditLog{EventId: "event-a"}).Error, "event IDs must remain unique")
				})
			}
		})
	}
}

// TestLogBoundariesDatabaseMatrix verifies Task.MediaType migration/backfill,
// LogFilter scope isolation, and AuditLogFilter exclude_category/method/route
// across SQLite, MySQL, and PostgreSQL (both fresh and upgrade paths).
func TestLogBoundariesDatabaseMatrix(t *testing.T) {
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			var driver gorm.Dialector
			switch dialect {
			case "sqlite":
				driver = sqlite.Open(":memory:")
			case "mysql":
				dsn := os.Getenv("TEST_MYSQL_DSN")
				if dsn == "" {
					t.Skip("TEST_MYSQL_DSN is not configured")
				}
				driver = mysql.Open(dsn)
			case "postgres":
				dsn := os.Getenv("TEST_POSTGRES_DSN")
				if dsn == "" {
					t.Skip("TEST_POSTGRES_DSN is not configured")
				}
				driver = postgres.Open(dsn)
			}

			db, err := gorm.Open(driver, &gorm.Config{})
			require.NoError(t, err)
			sqlDB, err := db.DB()
			require.NoError(t, err)
			sqlDB.SetMaxOpenConns(1)

			prevMainType := common.MainDatabaseType()
			prevLogType := common.LogDatabaseType()
			common.SetMainDatabaseType(common.DatabaseType(dialect))
			common.SetLogDatabaseType(common.DatabaseType(dialect))
			t.Cleanup(func() {
				common.SetMainDatabaseType(prevMainType)
				common.SetLogDatabaseType(prevLogType)
				assert.NoError(t, sqlDB.Close())
			})

			versionSQL := "SELECT version()"
			if dialect == "sqlite" {
				versionSQL = "SELECT sqlite_version()"
			}
			var version string
			require.NoError(t, db.Raw(versionSQL).Scan(&version).Error)
			t.Logf("database version: %s", version)

			for _, upgrade := range []bool{false, true} {
				t.Run(fmt.Sprintf("upgrade=%v", upgrade), func(t *testing.T) {
					txDB := db
					switch dialect {
					case "mysql":
						// DDL commits implicitly. Never migrate or drop tables in the supplied database.
						config, err := sqlmysql.ParseDSN(os.Getenv("TEST_MYSQL_DSN"))
						require.NoError(t, err)
						config.DBName = fmt.Sprintf("log_boundary_test_%d", time.Now().UnixNano())
						name := clause.Table{Name: config.DBName}
						require.NoError(t, db.Exec("CREATE DATABASE ? CHARACTER SET utf8mb4", name).Error)
						t.Cleanup(func() { assert.NoError(t, db.Exec("DROP DATABASE ?", name).Error) })
						txDB, err = gorm.Open(mysql.Open(config.FormatDSN()), &gorm.Config{})
						require.NoError(t, err)
						pool, err := txDB.DB()
						require.NoError(t, err)
						t.Cleanup(func() { assert.NoError(t, pool.Close()) })
					case "postgres":
						txDB = db.Begin()
						require.NoError(t, txDB.Error)
						t.Cleanup(func() { assert.NoError(t, txDB.Rollback().Error) })
						schemaName := fmt.Sprintf("log_boundary_test_%d", time.Now().UnixNano())
						require.NoError(t, txDB.Exec("CREATE SCHEMA ?", clause.Table{Name: schemaName}).Error)
						require.NoError(t, txDB.Exec("SET LOCAL search_path TO ?", clause.Table{Name: schemaName}).Error)
					case "sqlite":
						t.Cleanup(func() {
							assert.NoError(t, txDB.Migrator().DropTable(&Task{}, &Midjourney{}, &Log{}, &AuditLog{}))
						})
					}

					prevDB := DB
					prevLogDB := LOG_DB
					DB = txDB
					LOG_DB = txDB
					t.Cleanup(func() {
						DB = prevDB
						LOG_DB = prevLogDB
					})

					var legacyIndexes []gorm.Index
					if upgrade {
						// Task schema from v1.0.0-rc.53, before media_type was added.
						type legacyTask struct {
							ID          int64 `gorm:"primary_key;AUTO_INCREMENT"`
							CreatedAt   int64 `gorm:"index"`
							UpdatedAt   int64
							TaskID      string                `gorm:"type:varchar(191);index"`
							Platform    constant.TaskPlatform `gorm:"type:varchar(30);index"`
							UserId      int                   `gorm:"index"`
							Group       string                `gorm:"type:varchar(50)"`
							ChannelId   int                   `gorm:"index"`
							Quota       int
							Action      string     `gorm:"type:varchar(40);index"`
							Status      TaskStatus `gorm:"type:varchar(20);index"`
							FailReason  string
							SubmitTime  int64           `gorm:"index"`
							StartTime   int64           `gorm:"index"`
							FinishTime  int64           `gorm:"index"`
							Progress    string          `gorm:"type:varchar(20);index"`
							Properties  Properties      `gorm:"type:json"`
							PrivateData TaskPrivateData `gorm:"column:private_data;type:json"`
							Data        []byte          `gorm:"type:json"`
						}
						require.NoError(t, txDB.Table("tasks").AutoMigrate(&legacyTask{}))
						indexes, err := txDB.Migrator().GetIndexes(&Task{})
						require.NoError(t, err)
						require.NotEmpty(t, indexes)
						legacyIndexes = indexes
						require.NoError(t, txDB.Table("tasks").Create([]map[string]any{
							{"task_id": "legacy_img", "platform": "midjourney", "user_id": 1, "action": "IMAGINE", "status": "SUCCESS", "submit_time": 100, "progress": "100%"},
							{"task_id": "legacy_vid", "platform": "kling", "user_id": 1, "action": "text2video", "status": "SUCCESS", "submit_time": 101, "updated_at": 123, "progress": "100%", "quota": 270, "properties": Properties{Input: "legacy video"}, "private_data": TaskPrivateData{UpstreamTaskID: "legacy-request"}},
							{"task_id": "legacy_aud", "platform": "suno", "user_id": 1, "action": "MUSIC", "status": "SUCCESS", "submit_time": 102, "progress": "100%"},
						}).Error)
					}

					// Run migration + backfill twice to verify idempotency.
					for range 2 {
						require.NoError(t, txDB.AutoMigrate(&Task{}, &Midjourney{}, &Log{}))
						require.NoError(t, MigrateAuditLogs())
						require.NoError(t, BackfillTaskMediaTypes())
						assert.True(t, txDB.Migrator().HasIndex(&Task{}, "idx_tasks_media_type"))
						if upgrade {
							var video Task
							require.NoError(t, txDB.Where("task_id = ?", "legacy_vid").First(&video).Error)
							assert.EqualValues(t, 123, video.UpdatedAt)
							assert.EqualValues(t, 123, video.ToOpenAIVideo().CompletedAt)
							assert.Equal(t, constant.TaskMediaTypeVideo, video.MediaType)
							assert.Equal(t, 270, video.Quota)
							assert.Equal(t, "legacy video", video.Properties.Input)
							assert.Equal(t, "legacy-request", video.PrivateData.UpstreamTaskID)
							indexes, err := txDB.Migrator().GetIndexes(&Task{})
							require.NoError(t, err)
							byName := make(map[string]gorm.Index, len(indexes))
							for _, index := range indexes {
								byName[index.Name()] = index
							}
							for _, previous := range legacyIndexes {
								current, ok := byName[previous.Name()]
								require.True(t, ok, "preserve %s", previous.Name())
								assert.Equal(t, previous.Columns(), current.Columns())
								unique, known := previous.Unique()
								currentUnique, currentKnown := current.Unique()
								assert.Equal(t, known, currentKnown)
								assert.Equal(t, unique, currentUnique)
							}
						}
					}

					assert.True(t, txDB.Migrator().HasColumn(&Task{}, "media_type"))

					// Insert a synchronous image task directly via Insert().
					syncTask := &Task{
						TaskID:     "sync_img_1",
						Platform:   "openai",
						UserId:     1,
						Action:     constant.TaskActionImageGeneration,
						Status:     TaskStatusSuccess,
						SubmitTime: 200,
						FinishTime: 201,
						Progress:   "100%",
						PrivateData: TaskPrivateData{
							Sync:            true,
							ResultDiscarded: true,
						},
					}
					require.NoError(t, syncTask.Insert())
					assert.Equal(t, constant.TaskMediaTypeImage, syncTask.MediaType)

					// Unfinished task poller must ignore terminal sync tasks.
					assert.False(t, HasUnfinishedSyncTasks())

					imgTasks := TaskGetAllUserTask(1, 0, 20, SyncTaskQueryParams{MediaType: constant.TaskMediaTypeImage})
					imgCount := TaskCountAllUserTask(1, SyncTaskQueryParams{MediaType: constant.TaskMediaTypeImage})
					if upgrade {
						assert.EqualValues(t, 2, imgCount)
						assert.Len(t, imgTasks, 2)
						assert.EqualValues(t, 1, TaskCountAllUserTask(1, SyncTaskQueryParams{MediaType: constant.TaskMediaTypeVideo}))
						assert.EqualValues(t, 1, TaskCountAllUserTask(1, SyncTaskQueryParams{MediaType: constant.TaskMediaTypeAudio}))
					} else {
						assert.EqualValues(t, 1, imgCount)
						require.Len(t, imgTasks, 1)
						assert.True(t, imgTasks[0].PrivateData.Sync)
					}

					for _, status := range []TaskStatus{TaskStatusQueued, TaskStatusSubmitted, TaskStatusInProgress} {
						task := &Task{TaskID: string(status), UserId: 2, Status: status}
						require.NoError(t, task.Insert())
					}
					queue := SyncTaskQueryParams{Status: "QUEUED,SUBMITTED"}
					assert.Len(t, TaskGetAllUserTask(2, 0, 10, queue), 2)
					assert.EqualValues(t, 2, TaskCountAllUserTask(2, queue))
					assert.Len(t, TaskGetAllTasks(0, 10, queue), 2)
					assert.EqualValues(t, 2, TaskCountAllTasks(queue))
					assert.EqualValues(t, 1, TaskCountAllTasks(SyncTaskQueryParams{Status: TaskStatusQueued}))

					// Verify LogFilter Types scoping (model vs billing).
					require.NoError(t, txDB.Create([]Log{
						{UserId: 1, CreatedAt: 100, Type: LogTypeTopup, Content: "topup", RequestId: "r1"},
						{UserId: 1, CreatedAt: 101, Type: LogTypeConsume, Content: "consume", ModelName: "gpt-5", RequestId: "r2"},
						{UserId: 1, CreatedAt: 102, Type: LogTypeSystem, Content: "checkin", RequestId: "r3"},
						{UserId: 1, CreatedAt: 103, Type: LogTypeError, Content: "err", ModelName: "gpt-5", RequestId: "r4"},
						{UserId: 1, CreatedAt: 104, Type: LogTypeRefund, Content: "refund", RequestId: "r5"},
					}).Error)
					modelLogs, modelTotal, err := GetUserLogs(1, LogFilter{Types: LogTypesForScope(LogScopeModel)}, 0, 20)
					require.NoError(t, err)
					assert.EqualValues(t, 3, modelTotal)
					for _, l := range modelLogs {
						assert.Contains(t, []int{LogTypeConsume, LogTypeError, LogTypeRefund}, l.Type)
					}
					billingLogs, billingTotal, err := GetUserLogs(1, LogFilter{Types: LogTypesForScope(LogScopeBilling)}, 0, 20)
					require.NoError(t, err)
					assert.EqualValues(t, 3, billingTotal)
					for _, l := range billingLogs {
						assert.Contains(t, []int{LogTypeTopup, LogTypeSystem, LogTypeRefund}, l.Type)
					}

					// Verify AuditLogFilter exclude_category, method, and route filtering.
					require.NoError(t, txDB.Create([]AuditLog{
						{EventId: "a1", UserId: 1, ActorRole: common.RoleCommonUser, CreatedAt: 100, Category: AuditCategoryLogin, Method: "POST", Route: "/api/user/login", Success: true},
						{EventId: "a2", UserId: 1, ActorRole: common.RoleCommonUser, CreatedAt: 101, Category: AuditCategoryAccessToken, Method: "GET", Route: "/api/token/", Success: true},
						{EventId: "a3", UserId: 1, ActorRole: common.RoleCommonUser, CreatedAt: 102, Category: AuditCategoryAccessToken, Method: "POST", Route: "/api/channel/", Success: true},
						{EventId: "a4", UserId: 1, ActorRole: common.RoleCommonUser, CreatedAt: 103, Category: AuditCategoryOperation, AuthMethod: "access_token", Method: "POST", Route: "/api/channel/", Success: true},
					}).Error)
					consoleAudits, consoleTotal, err := GetAuditLogs(AuditLogFilter{ExcludeCategory: AuditCategoryAccessToken, ExcludeAuthMethod: "access_token"}, 0, 20, common.RoleRootUser)
					require.NoError(t, err)
					assert.EqualValues(t, 1, consoleTotal)
					require.Len(t, consoleAudits, 1)
					assert.Equal(t, "a1", consoleAudits[0].EventId)

					apiAudits, apiTotal, err := GetAuditLogs(AuditLogFilter{
						Category: AuditCategoryAccessToken,
						Method:   "POST",
						Route:    "/api/channel",
					}, 0, 20, common.RoleRootUser)
					require.NoError(t, err)
					assert.EqualValues(t, 1, apiTotal)
					require.Len(t, apiAudits, 1)
					assert.Equal(t, "a3", apiAudits[0].EventId)

					// Verify unified MediaTaskGetAll / MediaTaskGetUser across tasks and midjourneys.
					require.NoError(t, txDB.Create([]Midjourney{
						{
							UserId:     1,
							ChannelId:  7,
							Code:       1,
							Action:     constant.MjActionImagine,
							MjId:       "mj_img_1",
							Status:     "SUCCESS",
							Progress:   "100%",
							SubmitTime: 1_700_000_250_400, // 1700000250s (newer than syncTask=200)
							StartTime:  1_700_000_251_000,
							FinishTime: 1_700_000_260_000,
							Prompt:     "cyberpunk skyline",
							ImageUrl:   "https://example.invalid/mj1.png",
						},
						{
							UserId:     1,
							ChannelId:  7,
							Code:       1,
							Action:     constant.MjActionVideo,
							MjId:       "mj_vid_1",
							Status:     "SUCCESS",
							Progress:   "100%",
							SubmitTime: 1_700_000_250_999, // end-of-second boundary
							StartTime:  1_700_000_252_000,
							FinishTime: 1_700_000_270_000,
							Prompt:     "ocean waves",
							VideoUrl:   "https://example.invalid/mj1.mp4",
						},
						{
							UserId:     1,
							ChannelId:  7,
							Code:       1,
							Action:     constant.MjActionUpscale,
							MjId:       "mj_queued_1",
							Status:     "SUBMITTED",
							Progress:   "0%",
							SubmitTime: 1_700_000_150_000, // 1700000150s
						},
						{
							UserId:     2,
							ChannelId:  9,
							Code:       0,
							Action:     constant.MjActionImagine,
							MjId:       "mj_other_user",
							Status:     "FAILURE",
							Progress:   "100%",
							SubmitTime: 1_700_000_300_000,
						},
					}).Error)
					require.NoError(t, (&Task{
						TaskID:     "task_mid_time",
						Platform:   "openai",
						UserId:     1,
						ChannelId:  7,
						Action:     constant.TaskActionImageGeneration,
						Status:     TaskStatusSuccess,
						SubmitTime: 1_700_000_200,
						Progress:   "100%",
					}).Insert())

					// Cross-table ordering + pagination for user 1 inside the [1700000150, 1700000250] window.
					windowQuery := SyncTaskQueryParams{
						StartTimestamp: 1_700_000_150,
						EndTimestamp:   1_700_000_250,
					}
					page1, totalWindow := MediaTaskGetUser(1, 0, 2, windowQuery)
					assert.EqualValues(t, 4, totalWindow)
					require.Len(t, page1, 2)
					page2, totalWindow2 := MediaTaskGetUser(1, 2, 2, windowQuery)
					assert.EqualValues(t, 4, totalWindow2)
					require.Len(t, page2, 2)
					orderedIDs := make([]string, 0, 4)
					for _, rec := range append(page1, page2...) {
						if rec.Task != nil {
							assert.Zero(t, rec.Task.ChannelId)
							orderedIDs = append(orderedIDs, rec.Task.TaskID)
						} else {
							require.NotNil(t, rec.Midjourney)
							assert.Zero(t, rec.Midjourney.ChannelId)
							orderedIDs = append(orderedIDs, rec.Midjourney.MjId)
						}
					}
					assert.Equal(t, []string{"mj_vid_1", "mj_img_1", "task_mid_time", "mj_queued_1"}, orderedIDs)

					// Media type filters combine tasks and midjourneys accurately.
					imgWindow, imgWindowTotal := MediaTaskGetUser(1, 0, 10, SyncTaskQueryParams{
						MediaType:      constant.TaskMediaTypeImage,
						StartTimestamp: 1_700_000_150,
						EndTimestamp:   1_700_000_250,
					})
					assert.EqualValues(t, 3, imgWindowTotal)
					assert.Len(t, imgWindow, 3)

					vidWindow, vidWindowTotal := MediaTaskGetUser(1, 0, 10, SyncTaskQueryParams{
						MediaType:      constant.TaskMediaTypeVideo,
						StartTimestamp: 1_700_000_150,
						EndTimestamp:   1_700_000_250,
					})
					assert.EqualValues(t, 1, vidWindowTotal)
					require.Len(t, vidWindow, 1)
					require.NotNil(t, vidWindow[0].Midjourney)
					assert.Equal(t, "mj_vid_1", vidWindow[0].Midjourney.MjId)

					// Audio filter skips midjourneys cleanly.
					_, audWindowTotal := MediaTaskGetUser(1, 0, 10, SyncTaskQueryParams{
						MediaType:      constant.TaskMediaTypeAudio,
						StartTimestamp: 1_700_000_150,
						EndTimestamp:   1_700_000_250,
					})
					assert.Zero(t, audWindowTotal)

					// TaskID lookup matches mj_id directly, and user scope isolates user 2.
					byMjID, byMjTotal := MediaTaskGetUser(1, 0, 10, SyncTaskQueryParams{TaskID: "mj_img_1"})
					assert.EqualValues(t, 1, byMjTotal)
					require.Len(t, byMjID, 1)
					assert.Equal(t, "mj_img_1", byMjID[0].Midjourney.MjId)
					_, foreignTotal := MediaTaskGetUser(1, 0, 10, SyncTaskQueryParams{TaskID: "mj_other_user"})
					assert.Zero(t, foreignTotal)

					// Grouped queue status matches both tasks (QUEUED/SUBMITTED) and midjourneys (SUBMITTED).
					_, allQueuedTotal := MediaTaskGetAll(0, 10, SyncTaskQueryParams{Status: "QUEUED,SUBMITTED"})
					assert.EqualValues(t, 3, allQueuedTotal)

					// Channel filter matches admin query and invalid channel ID fails closed without SQL errors.
					chItems, chTotal := MediaTaskGetAll(0, 10, SyncTaskQueryParams{ChannelID: "9"})
					assert.EqualValues(t, 1, chTotal)
					require.Len(t, chItems, 1)
					require.NotNil(t, chItems[0].Midjourney)
					assert.Equal(t, 9, chItems[0].Midjourney.ChannelId)
					badChItems, badChTotal := MediaTaskGetAll(0, 10, SyncTaskQueryParams{ChannelID: "not-a-number"})
					assert.Zero(t, badChTotal)
					assert.Empty(t, badChItems)
				})
			}
		})
	}
}
