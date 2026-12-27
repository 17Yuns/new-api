# 用户分组与定价分组分离复核及修复报告

2026-12-27 · 基线 `03ccfbd6e` · 对照 [原审计文档](GROUP_SEPARATION_AUDIT.md)

## 结论

原文的倍率公式成立，应用范围和升级保证需要收窄。复核时实际复现了空令牌转回会员组、跨组重试预扣不足、空值误判免费、后台充值配置重载丢失、模型广场显示旧价格等问题。本次已修改工作区代码并补充回归测试。未部署，未连接业务数据库，未改动原审计文档或历史账单。

对 PostgreSQL 部署最重要的结果是，使用 PostgreSQL 17.6 做新装和两种旧库升级，各启动两次均通过。现存会员配置、旧定价倍率和两者之间的覆盖规则分别处理。本次没有新增业务表、列或索引。

## 复现与修复

| 范围 | 原因或复现结果 | 修复及回归依据 |
| --- | --- | --- |
| 空令牌和模型列表 | 会员为 `vip`、默认定价组为 `claude` 时，模型查询和重试仍可能读到 `vip` | `controller/model.go` 保留原始令牌字段，模型查询使用已解析的定价组，缺少上下文时再解析默认组。`relay/common/relay_info.go` 的重试沿用定价组。显式 `auto` 仍按自动组规则处理 |
| Playground 和可见性 | 控制台上下文初始的 `group` 是会员名。空请求没有重新选组，同名组又可能跳过排除规则 | `middleware/distributor.go` 统一解析和检查请求组。`service/group.go` 最后应用排除规则，清除已删除的定价组，保留可见的 `auto`。回归覆盖允许、排除、已删除、空请求 |
| 自动切组预扣 | 1000 个输入单位从覆盖倍率 `0.9` 切到 `0.8 × 1.3`，原预扣停在 900 | `relay/helper/price.go` 和 `service/tiered_settle.go` 保留分组计算前的估算值，切组重算到 1040。免费切付费时创建计费会话。图像保留原有按实际数量刷新路径 |
| 免费与异步结算 | 缺少折扣、空对象和 JSON `null` 都可能解成 0。旧任务查不到用户时仍可能按原价重算 | 拒绝缺失或空折扣、空定价倍率、空覆盖倍率。保留显式零。按用量表达式计价的任务在免费组遵循免费预扣开关。新任务的冻结零倍率经数据库往返后仍按零结算。没有可靠历史倍率且无法确定用户或定价组时，跳过重算并保留原额度 |
| 配置保存和重载 | 旧充值项写入后再单独写会员组，第二次写入错误可能被忽略，重载后数值回退。原来清空再填充会员表还有空窗 | `model/option.go` 在同一事务更新会员组和充值视图，使用 `lockForUpdate`，数据库失败时不发布新内存值。重载优先读取会员组，跳过旧充值项。单进程保存与重载互斥，会员表一次替换。回归模拟第二条写入失败并检查回滚 |
| 首次升级 | 旧库可在没有 `GroupRatio` 行时使用内置 `vip`、`svip`。把可见性规则复制两份还会造成修改失效 | 仅在旧库确有对应渠道能力时恢复隐式池，保留原显式价格。发现会员时纳入套餐和订阅快照，旧会员初始折扣为 1。查询失败中止本次初始化。旧可见性规则继续使用原配置 |
| 管理员接口 | 路由覆盖测试发现 `GET /api/user_group/` 缺少个人访问令牌规则 | 保留 `AdminAuth`，按现有分组读取约定登记 `group:read`，在认证前禁用缓存。游客返回 401，普通用户和仅有 `profile:read` 的管理员返回 403，具有 `group:read` 的管理员返回 200。四种响应均检查 `no-store` |
| 定价与编辑页面 | 零倍率显示成 1 倍，切换账号或会员组仍复用旧价格，重名会覆盖配置，把其他组改成 `default` 后无法改回 | 复用 `getConfiguredGroupRatio`，定价查询按账号和会员组区分。只保护原默认会员行。空名称、重复名称和无效数值禁止保存。编辑定价表时仅使用真实定价组，保留 Auto 的描述和图标 |
| Windows 测试清理 | 日志轮转测试留下最后一个打开的文件，临时目录删除失败 | `logger.CloseLogFile` 与日志写入互斥，测试退出时关闭文件并恢复原写入器。完整中间件包重跑通过 |

## 行为约定与边界

- 保持显式覆盖优先，覆盖值 0 有效。没有覆盖时按会员折扣乘定价倍率。检查业务代码未发现分组解析器之外直接组合旧倍率读取函数的入口。历史消费日志缺少分解字段时沿用原展示路径。
- 旧 `TopupGroupRatio` 接口按整表替换处理。省略的已知会员组恢复充值倍率 1，未知名称拒绝。新会员组配置是权威来源。
- 单独删除定价组后，运行时先尝试已配置且可用的默认组，再尝试真实存在且可用的同名组、`default`、按名称排序的第一个可用组。没有可用组时拒绝选路。没有强制改写存量会员配置。再次提交会员配置时须指定有效默认组。
- 控制台仍按变化项分次保存，先保存 `GroupRatio`。未修改的空 `{}` 不会单独提交。后端批量写入会按同批新定价组校验引用。会员与充值项单次写入可回滚，多个 HTTP 请求之间没有整体事务，后续请求失败时先前成功的独立设置可能已经生效。
- 已有 `user_group_setting.groups` 记录不执行首次升级逻辑，避免覆盖人工设置。旧版本已保存为数字 0 的误配置无法与主动免费区分。本次未批量重写这些记录，也未重算历史费用。

## 数据库验证记录

上游 GitHub 最新发布查询返回 `v1.0.0-rc.53`。从对应发布源码编译种子程序，通过该版本的 `model.InitDB()` 和 `model.InitLogDB()` 建库，再用当前工作区编译的程序运行相同入口和 `model.InitOptionMap()`。每轮使用独立主库与日志库，每个场景以两个独立进程启动。PostgreSQL 和 MySQL 仅绑定本机回环地址，SQLite 使用独立文件。

| 数据库 | 新库 | 旧库有显式倍率 | 旧库沿用内置倍率 |
| --- | --- | --- | --- |
| PostgreSQL 17.6 | 两次通过 | 两次通过 | 两次通过 |
| MySQL 8.0.40 | 两次通过 | 两次通过 | 两次通过 |
| SQLite 3.50.4 | 两次通过 | 两次通过 | 两次通过 |

校验了旧用户余额 9500、套餐升降组、旧日志、用户名索引、用户名唯一性和选项键唯一性。显式旧倍率 `vip=0.8` 没有叠加第二次折扣，旧覆盖价 `0.92` 保持有效。隐式池仍可按倍率 1 选路。第一次调整充值倍率后第二次启动保留设置。另测新池与会员一起写入、无效引用拒绝及重载后 `1.04` 的组合倍率。

运行时使用的临时验证目录记为 `$dir`。以下是使用的主要 PowerShell 命令。临时种子、核验脚本、测试库和编译产物在验证后清理，仓库保留 Go 回归用例。

```powershell
(Invoke-RestMethod 'https://api.github.com/repos/QuantumNous/new-api/releases/latest').tag_name
curl.exe -fsSL --retry 3 https://codeload.github.com/QuantumNous/new-api/tar.gz/refs/tags/v1.0.0-rc.53 -o upstream.tgz
tar -xzf upstream.tgz
# 发布源码目录
go build -o "$dir\seed.exe" "$dir\seed.go"
# 工作区根目录
go build -o "$dir\verify.exe" "$dir\verify.go"
& "$dir\run.ps1"
# 脚本初始化独立实例时执行
& "$pgbin\initdb" -D $localpg -U groupreview -A trust -E UTF8 --locale=C
& mysqld.exe --no-defaults --initialize-insecure "--datadir=$localmy" --console
```

## 自动化检查

- Go 1.27.5。扩大测试范围后，首次执行下列组合命令时，路由登记检查报告新增接口缺少权限规则。补齐规则、缓存头和身份测试后，路由与中间件包均已重跑通过。`types` 与 `logger` 没有独立测试文件。构建、静态检查、格式和差异检查通过。
- Bun 1.3.12。前端 21 个测试文件、365 个测试通过。七份语言文件同步报告缺失键均为 0，未新增翻译键。格式、Lint、TypeScript 和生产构建通过。

```powershell
go test -count=1 ./common ./types ./setting/ratio_setting ./model ./controller ./middleware ./service ./relay ./relay/common ./relay/helper ./logger ./router
go test -count=1 ./router ./middleware
go build ./...
go vet ./...
git diff --check
Set-Location web
$files = @(git diff --name-only --relative -- 'src/*.ts' 'src/*.tsx') + @('src/features/pricing/__tests__/pricing-data.test.tsx')
bunx oxfmt --check @files
bunx oxlint @files
bunx vitest run src/features/system-settings/models/__tests__/group-settings.test.tsx src/features/system-settings/models/__tests__/group-pricing-decimals.test.tsx src/features/pricing/ src/features/usage-logs/components/__tests__/group-filter.test.tsx src/features/users/components/__tests__/ src/features/channels/components/__tests__/group-filter.test.tsx
bunx -p typescript tsc -b --pretty false
bun run i18n:sync
bun run build
```

权限复核参考 OWASP [Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)、[Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)、[Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) 和 [ASVS 5.0.0 V8.3.1](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x17-V8-Authorization.md)。核验范围为服务端角色、个人访问令牌读取权限和请求分组检查。未修改登录、凭据签发或会话生命周期，未进行全系统 ASVS 认证。

本次使用隔离数据和本地回归测试。未接入真实上游进行付费调用，未进行多节点并发压测或生产流量回放。
