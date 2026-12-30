# QuantumNous/new-api 上游同步评审

**已确认不移植 [PR #7449](https://github.com/QuantumNous/new-api/pull/7449)，保留用户组与计价组分离的设计。** 本轮上游新功能已全部评审。其余 12 个功能提交与 70 个修复提交的行为已按本地实现整合。另纳入运行依赖、测试及结算重构等 4 个配套提交，跳过 6 个与本轮功能修复无关的性能、开发依赖或流水线变动。

| 核对项目 | 结果 |
| --- | --- |
| 本地基线 | `main` / `origin/main` 均为 `8ee14a2c7473645e336fffd6c2f6625991e57dd9`，分叉后 10 个本地提交 |
| 共同祖先 | [65e80c796](https://github.com/QuantumNous/new-api/commit/65e80c796ab47c42e0e37a27fddf6bf21c6f6b11)，2026-12-14 08:49:08 UTC |
| 上游快照 | [QuantumNous/new-api · main](https://github.com/QuantumNous/new-api/compare/65e80c796ab47c42e0e37a27fddf6bf21c6f6b11...2bd23b463c1d5d390d812975a8cf4e168361ae46) 到 `2bd23b463c1d5d390d812975a8cf4e168361ae46`，共 93 个提交 |
| 集成方式 | 在独立工作树选择性移植并逐项适配。保留本地提交和文件，不创建合并提交，不改远端。后续同步可从此上游快照继续对照 |
| Issue 快照 | 2026-12-29 17:20 UTC 建表，2026-12-30 09:17 UTC 复核上游 main 和 bug 列表。新增 #8886，#8361 已关闭，#5961 有新评论。按 [上游 bug 标签](https://github.com/QuantumNous/new-api/issues?q=is%3Aissue%20label%3Abug) 分页读取，排除 PR。覆盖全部开放项、从共同祖先时间起有更新的关闭项、相关历史项 |

[功能冲突](#功能冲突) · [业务规则评审](#业务规则评审) · [保留的本地实现](#保留的本地实现) · [升级影响](#升级影响) · [验证记录](#验证记录) · [提交清单](#提交清单) · [问题汇总](#问题汇总) · [协议转换回归](#协议转换回归) · [开放问题](#开放问题) · [近期关闭](#近期关闭) · [关联历史](#关联历史)

**上线前请优先核对[套餐收款与旧订单](#套餐收款与旧订单)。** 旧待付单缺少核验快照时要对照商户流水人工处理。Stripe 和 Creem 的周期商品后续扣款不会自动续期。多节点环境还要确认 Redis、固定密钥和视频共享目录，详见[升级影响](#升级影响)。

## 功能冲突

**令牌改回跟随用户组** · [e45011db1](https://github.com/QuantumNous/new-api/commit/e45011db171a61ca6e83926cb47c88f86016d36f) · 2026-12-30 维护者确认不移植

上游的编辑抽屉允许把令牌分组改回空值，含义是跟随用户组。这个 fork 的用户组决定可见范围、折扣和准入规则，实际路由及计费另用计价组。举例来说，用户组为 `vip`、默认计价组为 `standard` 时，清空令牌组在本地会优先选 `standard`。界面若写成跟随 `vip`，用户就可能误判实际可用模型与费率。

[令牌编辑抽屉](web/src/features/keys/components/api-keys-mutate-drawer.tsx) 保留指定计价组与 Auto，不增加“跟随用户组”选项。未指定组的旧令牌仍用 [ResolveDefaultPricingGroup](service/group.go)，依次考虑可用的默认计价组、同名组、`default` 和排序后的可用组。实际请求仍要通过 [准入检查](middleware/auth.go)。本轮没有批量改写令牌。

## 业务规则评审

17 条决策已逐项处理。16 条按确认方案实现，第 11 条按原约定保留，增加回归测试。下表给出实际入口与对应验证，后文保留每条规则的业务含义。外部服务的验证范围见[认证与验证边界](#认证与验证边界)。

| 条目 | 在哪里操作 | 服务端行为与回归 |
| --- | --- | --- |
| 1 · 套餐原价 | [套餐编辑](web/src/features/subscriptions/components/subscriptions-mutate-drawer.tsx) | [报价与价格检查](model/subscription_checkout.go) 支持 CNY、USD，空币种的旧套餐按 USD 读取。验证同币种、跨币种、精度和金额边界 |
| 2 · 展示与付款 | [钱包](web/src/features/wallet/components/subscription-plans-card.tsx)、[确认弹窗](web/src/features/subscriptions/components/dialogs/subscription-purchase-dialog.tsx)、账单历史 | [报价接口](controller/subscription_checkout.go) 与各支付回调核对版本和实收。[前端测试](web/src/features/subscriptions/components/__tests__/checkout.test.tsx) 覆盖切换币种、报价变化、余额不足和断网重试 |
| 3 · 重复购买 | 套餐编辑、购买确认、个人及管理员订阅列表 | [订阅](model/subscription.go) 与[到期任务](service/subscription_reset_task.go) 处理立即、顺延和用户选择。[三库测试](model/subscription_reset_test.go) 覆盖旧权益快照、生效时升组、重置、重复激活及限购 |
| 4 · Claude 拒答 | [渠道编辑](web/src/features/channels/components/drawers/channel-mutate-drawer.tsx)、[管理员日志详情](web/src/features/usage-logs/components/dialogs/details-dialog.tsx) | [响应识别](relay/channel/claude/relay-claude.go) 和[结算](service/billing.go) 分离。验证流式和非流式、有无输出、类别、预扣退回及个人日志隔离 |
| 5 · 并发与频率 | [用户组](web/src/features/system-settings/models/group-ratio-visual-editor.tsx)、套餐编辑、渠道编辑及[计价组频率](web/src/features/system-settings/request-limits/rate-limit-section.tsx) | [并发](service/relay_capacity.go) 与[频率](middleware/model-rate-limit.go) 独立生效。内存和真实 Redis 8.2.2 均验证跨密钥、跨组、钱包与套餐独立、渠道总量和释放。双网关另验长请求续租 |
| 6 · 调度 | [请求策略里的调度策略](web/src/features/system-settings/request-policies/scheduling-section.tsx)、模型编辑入口、管理员日志 | [策略匹配](model/scheduling_policy.go)、[重试](service/channel_select.go) 与[亲和](service/channel_affinity.go) 覆盖模型默认值、计价组覆盖、Auto 切组、双键及失败后不写入绑定 |
| 7 · 上游模型缺失 | 渠道编辑里的上游模型更新检查、待确认列表及管理员通知 | [巡检](controller/channel_upstream_update.go) 以事务更新渠道和路由。验证连续缺失、恢复、空响应、异常比例、手动停用、别名及通知去重 |
| 8 · 流式保活 | 调度策略中的心跳模式和时间 | [流式回归](controller/relay_stream_test.go) 覆盖真实 HTTP 状态、已发心跳后的流内错误、换组、取消及超时 |
| 9 · 流式用量 | 调度策略中的用量返回方式 | [聊天入口](relay/compatible_handler.go) 优先读取请求中明确指定的值。[流式回归](relay/channel/openai/stream_first_response_test.go) 覆盖用量帧与正文、结束原因共存，后台计量独立 |
| 10 · 历史摘要 | 渠道编辑中的 Responses 摘要预转换 | [请求转换](relay/responses_request.go) 只处理明确的摘要结构，验证一次兼容重试、已预转换和禁止改写的输入 |
| 11 · 对话中的系统消息 | 保留原行为，未增加开关 | [协议测试](relaykit/relayconvert/internal/claude_messages/to_oai_chat_req_test.go) 固定原角色和位置 |
| 12 · 视频 | 渠道编辑中的视频交付方式、[任务结果预览和下载](web/src/features/usage-logs/components/task-artifacts.tsx) | [网关视频处理](service/gateway_video.go) 与[三库测试](controller/relay_task_plugin_test.go) 覆盖原生异步、同步结果、网关异步、超时退款、领取幂等、下载权限、Range 和过期清理 |
| 13 · MiniMax 余额 | [渠道余额设置](web/src/features/channels/components/dialogs/minimax-balance-settings.tsx)、单次及批量查询 | [余额服务](controller/minimax_balance.go) 按地区访问官方接口。验证密钥不回显、换区重填、定时与手动分离、过时结果和低余额通知 |
| 14 · MiniMax 1004 | 管理员渠道测试结果 | [渠道测试](controller/channel-test.go) 和[界面测试](web/src/features/channels/lib/__tests__/channel-test.test.ts) 保留错误码并说明地区和密钥的核对方法 |
| 15 · 对外供应商 | [模型编辑](web/src/features/models/components/drawers/model-mutate-drawer.tsx) 中选择供应商 | [模型列表及详情](controller/model.go) 读取已启用的供应商名称，沿用模型匹配规则。验证改名刷新、令牌可见范围和内部渠道名隔离 |
| 16 · 账号切换与退出 | [内置 OIDC](web/src/features/system-settings/auth/oauth-section.tsx)、[自定义平台](web/src/features/system-settings/auth/custom-oauth/components/provider-form-dialog.tsx)、登录和退出对话框 | [退出流程](controller/oidc_logout.go) 与[会话测试](controller/auth_session_test.go) 覆盖开关组合、平台隔离、过期和重复回跳、本地会话撤销 |
| 17 · 可信首页 | [站点设置](web/src/features/system-settings/general/system-info-section.tsx) 里的可信来源 | [首页](web/src/features/home/index.tsx) 与[来源校验](controller/trusted_home_test.go) 覆盖默认隔离、来源变化、第三方跳转、字体、主题及存储 |

**第 1 条 · [#3199](https://github.com/QuantumNous/new-api/issues/3199) · 已选 C，已实现。** 每个订阅套餐独立选择人民币或美元定价。下单时按套餐定价币种与支付渠道的结算币种换算，同币种直接使用原价。例如 1 美元兑 7 元人民币，10 美元的套餐通过人民币渠道收 70 元，10 元的套餐收 10 元。切换系统显示币种不改变套餐定价。不回写历史订单或变更已有套餐原价。

**第 2 条 · [#3206](https://github.com/QuantumNous/new-api/issues/3206) · 按决策实现。** 套餐列表按系统设置的币种展示价格。结算时用户可以选择支付渠道支持的币种，确认付款前展示服务端核定的实付金额和币种。举例来说，套餐定价 10 美元，系统显示人民币，汇率为 1 美元兑 7 元，列表显示 ¥70。用户选择人民币支付时收 ¥70，选择美元支付时收 $10。人民币定价 259 元的套餐用人民币支付仍收 259 元。报价加载失败时保留弹窗，用户可原地重试。收到有效报价并确认前不发起付款。

**第 1、2 条的服务端校验与测试范围**

- 服务端从登录身份确定购买人，按套餐 ID 查询有效套餐及购买资格，校验支付渠道和币种的允许组合。严格校验请求字段及类型，拒绝非法值、重复字段和未授权的定价参数。使用参数化查询，客户端无权指定价格、汇率、优惠或发放的权益。
- 服务端从套餐原价和原币种直接计算实付，避免从展示价反推或二次换算。使用可信汇率及十进制金额，按结算币种的最小单位舍入。汇率缺失、失效、金额越界或付费套餐舍入成零时拒绝下单。报价变动时先让用户重新确认。弹窗按当次报价中的套餐展示价格、有效期、额度、升组和并发。跨币种报价与浏览器汇率不一致时，先刷新站点设置，仍不一致就暂停付款。关闭弹窗后同步刷新套餐列表。
- 创建订单时固定购买人、套餐及权益版本、原价、汇率、渠道、实付币种和金额，支付请求使用同一份订单数据。渠道使用固定商品价格时，核对实际商品与订单是否匹配。支付后不得按后来变更的套餐或汇率重新计算权益。
- 仅在服务端验证支付平台通知或主动查单后发放权益。核对商户、订单、交易、渠道、支付成功状态、币种和实收金额，任一不符或无法核实则不自动发放。订单完成和权益发放必须在同一事务内完成，重复通知和并发处理只能生效一次。
- [支付回归](controller/payment_webhook_availability_test.go) 与[数据库回归](model/subscription_reset_test.go) 覆盖同币种、跨币种、价格与汇率变化、请求参数篡改、非法输入、少付、错币种、订单与套餐不匹配、重复通知和并发结算。所有核验失败的场景均不得开通或升级套餐。

**第 3 条 · [#6978](https://github.com/QuantumNous/new-api/issues/6978) · 已选 D，已实现。** 管理员为每个套餐分别设置同一用户重复购买该套餐时的生效方式。可选立即叠加、到期顺延、购买时由用户选择。立即叠加时新旧两份额度各自可用、各自到期。到期顺延时新套餐接在已有同套餐的最后一期之后，生效前不发放新一期额度或升组权益。仅当管理员允许用户选择时，购买页才提供两种方式供选择。服务端校验所选方式是否符合该套餐配置，保留原有限购规则。

**第 4 条 · [#7551](https://github.com/QuantumNous/new-api/issues/7551) · 已选 D，已实现。** 管理员按渠道独立配置 Claude 在输出前明确拒绝回答时的计费方式。可选按上游回报的用量正常计费、对用户免收且由平台承担上游成本、按 [Anthropic 官方规则](https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback/pricing) 根据拒绝类别判断是否收费。已经输出部分内容后再拒绝，仍按输入和已输出的用量计费。拒绝状态、类别及是否已有输出以服务端收到的上游响应为准，不能仅凭输出计数为零免扣。

**第 5 条 · [#6333](https://github.com/QuantumNous/new-api/issues/6333) · 并发选 B，请求频率选 C，已实现。** 管理员在后台配置各项业务上限、开关和请求频率的统计时长，保存后由服务端读取并执行。调整这些限制无需修改代码或重新编译。下列数字只用于举例，不作为固定值或默认值。

- 用户组决定每个账号的钱包并发上限，例如普通用户每人 5 路、VIP 每人 20 路。同一账号的所有密钥和计价组共用钱包并发，各账号独立计数。
- 每个套餐可单独设置并发上限。使用套餐的请求占用该套餐的并发，使用钱包的请求占用钱包并发，两者不互相借用。以钱包 5 路、套餐 10 路为例，在渠道容量充足时可同时运行 5 个钱包请求和 10 个套餐请求，不能把 15 路全部用于钱包或全部用于套餐。数字仅为示例。
- 每条渠道可独立设置硬性并发上限，所有用户通过该渠道使用钱包和套餐的请求合计受限。
- [请求频率限制](middleware/model-rate-limit.go) 保留计价组规则，新增按用户组配置的每人总上限。用户组内每个账号独立计数，同一账号的所有密钥、计价组、钱包和套餐请求共用这个总上限。计价组继续按用户计数，未单独配置的计价组共用该用户的默认频率限制。
- 用户组和计价组两层频率限制可分别启用、关闭和调整。两层同时启用时，请求必须同时满足两层限制。关闭一层不影响另一层，也不改变并发限制。已验证后台修改生效、换密钥或计价组后账号总数连续、不同账号互不占用次数，以及关闭单层后的行为。
- 计价组的成功请求上限包含正在处理的请求。收到请求时先占一个名额，成功后按完成时间计数，失败或流内报错时释放。长请求会续租。用户组的总请求上限统计提交次数，失败不会返还次数。
- [提交入口回归](router/relay_router_test.go) 验证同一账号通过 API 耗尽总次数后，控制台聊天和两种 Midjourney 提交入口均返回 429。任务查询和下载不算新提交。

**第 6 条 · [#7640](https://github.com/QuantumNous/new-api/issues/7640) · 已选 B，已实现。** 管理后台增加「调度策略」入口。管理员可配置缓存亲和、渠道亲和和重试规则，再为模型选择默认策略。多个模型可以复用同一策略。策略中的次数、时长、触发条件均通过后台配置。

- 同一模型可按计价组单独指定策略。优先使用当前计价组对该模型指定的策略，未指定时使用模型默认策略。两处均未指定时沿用现有配置。修改或移除某个计价组的覆盖设置，不改变其他计价组的绑定。

- 缓存亲和让相同缓存键的请求优先回到可能命中缓存的上游，实际命中情况由上游决定。渠道亲和让同一会话尽量沿用原渠道。现有[渠道亲和规则](setting/operation_setting/channel_affinity_setting.go) 已支持模型匹配、缓存键和会话标识，可沿用现有的优先、严格及关闭模式。
- 策略支持分别配置单渠道重试次数、整次请求的最大尝试次数，以及哪些错误直接切换渠道。整次请求上限包含首次尝试，切换渠道或计价组不重新计数。已向客户端输出内容时不自动重发。严格绑定会话时不自动切换渠道。会话键与缓存键可同时记录，严格模式优先，同等级时会话优先。
- 策略仅在已获准且可用的渠道中选择，仍需遵守用户准入、模型权限和渠道并发上限。

**第 7 条 · [#5804](https://github.com/QuantumNous/new-api/issues/5804) · 已选 D，并支持通知管理员，已实现。** 管理员可以为每条渠道独立选择上游模型缺失时的处理方式，并在后台配置检测间隔、连续缺失次数、异常比例及通知开关。

- **人工确认**保留待移除清单，由管理员决定是否应用。**自动移除**在有效同步确认缺失时移除该渠道的模型关联。**自动暂停**在连续缺失达到配置次数后暂停该渠道对该模型的调度，后续有效同步确认模型恢复时自动恢复调度，不覆盖管理员的手动停用。
- 请求失败、超时、返回空列表或无法解析时，不计入连续缺失次数，不自动暂停或移除。保护手动添加的模型及映射别名。操作只影响当前渠道，保留其他渠道的同名模型和全局定价。
- 复用[现有管理员通知](service/user_notify.go)，按管理员的通知偏好发送模型待确认、自动移除、自动暂停、恢复及大批量缺失告警。通知列出渠道、受影响的模型、发生时间与处理结果。合并重复提醒时应区分渠道、模型和事件类型，避免相同数量的不同变更或恢复通知被过滤。

**第 8 条 · [#7130](https://github.com/QuantumNous/new-api/issues/7130) · 已选 D，已实现。** 将流式请求保活纳入第 6 条的调度策略。模型使用默认策略，计价组可覆盖。管理员可以选择继承现有全局设置、关闭提前保活、立即发送心跳或在指定时间内没有收到首个数据帧时再发送心跳。首次等待时间和后续心跳间隔均可在后台配置，示例秒数不写死。

提前发送心跳会提交 HTTP 200。提交前仍应保留真实的 HTTP 错误状态，提交后遇到上游错误需按流式协议报告。心跳不算模型输出，也不应计入首个模型内容到达时间或计费量。已覆盖首个数据帧先到、心跳先到、上游错误、客户端断开以及未配置策略时的兼容行为。

**第 9 条 · [#4370](https://github.com/QuantumNous/new-api/issues/4370) · 已选 D，已实现。** 在调度策略中配置 OpenAI 兼容流式聊天接口对客户端返回 Token 用量的方式。客户端明确指定 `stream_options.include_usage` 时优先遵循请求。未指定时，管理员可选择默认返回、默认不返回或跟随上游。跟随上游时保留上游实际返回的用量，不额外补发。未配置策略时沿用现有的默认返回行为。

该设置仅影响发给客户端的数据。关闭时跳过单独的用量消息，与正文、工具调用或结束原因同一条消息中的用量仅移除 `usage` 字段。保留服务端采集用量、计费和日志记录。报告确认了额外的用量消息，未提供具体客户端发生崩溃的证据。

**第 10 条 · [#7804](https://github.com/QuantumNous/new-api/issues/7804) · 以 C 为主，保留 B，已实现。** 由网关处理已知的 Responses 历史摘要格式差异。默认先按原格式发送，仅当目标上游明确返回与 `input.reasoning` 格式匹配的 400 错误时，才向该渠道转换并重试一次。管理员可在已知需要兼容的渠道开启预转换，首次请求就使用兼容格式，避免先失败一次。

- 只处理历史中 `type=reasoning`、没有 `summary` 且 `content` 为非空数组、每项均为有效 `summary_text` 的记录，将该数组移到 `summary`。不覆盖已有摘要，不改写普通消息、真实推理内容、混合类型或加密数据。转换只用于当前渠道，切换渠道时仍从原请求构造。
- 未匹配到可转换内容、已预转换、已发出模型内容、超时或无法确认上游拒收时不触发本次兼容重试。兼容重试计入整次请求的尝试上限，不能和普通重试循环叠加或重复扣费。

**第 11 条 · [#7307](https://github.com/QuantumNous/new-api/issues/7307) · 已选 A，保留现状。** 维护者尚未在本站遇到该问题。Claude 转 Chat 时保留对话中途系统消息的原始角色和位置，不自动移到开头或降为用户消息，暂不增加转换开关。若后续出现具体案例，再结合目标模型、接口版本和脱敏请求核对。

**第 12 条 · [#3352](https://github.com/QuantumNous/new-api/issues/3352) · 已选 D，已实现。** 保留原生异步视频任务。对于直接返回视频数据的上游，管理员可在后台按渠道选择同步直返或由网关转为异步任务，并配置网关保存视频的期限。

- 同步直返时，请求等待生成完成后直接返回视频结果，网关不留存视频文件。上游已返回有效视频时，不因缺少任务编号而报错。
- 转为异步时，网关先返回任务编号，后台等待上游生成完成，再提供进度查询和受权限控制的结果下载。视频文件与任务记录分开保存，按设置到期清理，保留必要的任务状态和计费记录。结果列表加载失败时可在弹窗内重试。已过期或采用同步直返且未留存的任务不显示下载入口。
- 两种方式都需限制响应大小和等待时间，避免将视频正文写入任务记录或日志。已覆盖超时、生成失败、重复查询、下载权限及到期清理，确保同一次成功生成只结算一次。

**第 13 条 · [#3109](https://github.com/QuantumNous/new-api/issues/3109) · 已选 C，已实现。** 管理员可按 MiniMax 渠道选填独立的 Admin Key，手动或定时查询对应空间的按量付费余额。余额低于设定值时通知管理员。查询间隔、告警阈值和通知方式均可在后台配置。未配置 Admin Key 的渠道仍可用普通 API Key 调用模型。

仅授权管理员可配置或更换 Admin Key。密钥加密存储，保存后不回显，不写入日志或通知。服务端只向所选中国站或国际站的 MiniMax 官方余额接口发送该密钥，禁止发往自定义渠道地址或用于模型转发。官方尚未明确该密钥能否限制为只读余额权限。

**第 14 条 · [#6516](https://github.com/QuantumNous/new-api/issues/6516) · 已选 B，已实现。** MiniMax 返回 `1004` 时，在管理员的渠道测试结果中保留上游错误码，提示先核对 API Key 和中国站、国际站的接口地址是否匹配。配置无误仍失败时，提示向服务商核实接入条件。提示不包含密钥、请求头或请求正文。

[MiniMax 官方错误码说明](https://platform.minimaxi.com/docs/api-reference/errorcode) 将 `1004` 列为授权错误。报告者在 Go 1.25 构建中遇到该问题，本仓库使用 Go 1.27.5，尚未复现，也未确认与 TLS 有关。保留现有 Go 版本和 TLS 安全设置。

**第 15 条 · [#7672](https://github.com/QuantumNous/new-api/issues/7672) · 已选 C，已实现。** 管理员在模型管理中为每个模型配置对外展示的供应商名称。客户端查询 `/v1/models` 时，已配置的模型通过 `owned_by` 返回该名称。例如，GPT-5 可显示 OpenAI，Claude 可显示 Anthropic。名称由管理员设置，不在代码中固定。

同一模型通过不同计价组、不同渠道提供或发生调度切换时，对外名称保持一致。后台渠道名称不对外公开。该设置只影响接口展示，不改变模型 ID、可见范围、渠道调度或计费。

**第 16 条 · [#5156](https://github.com/QuantumNous/new-api/issues/5156) · 已选 D，已实现。** 管理员可为每个 OIDC 登录平台分别配置「切换账号」和「统一退出」，两个开关互相独立。默认只退出本站。普通用户名和密码登录的退出行为保持不变。

- 开启「切换账号」后，用户可以在登录时要求支持该功能的平台重新展示账号选择页，避免自动登录上次使用的账号。切换账号无需开启统一退出。
- 开启「统一退出」后，允许用户同时退出本次登录所用的身份平台，操作前提示可能影响使用该平台的其他应用。先撤销本站会话，再向对应平台发起退出。平台不支持、取消或退出失败时，本站仍保持退出，并告知用户平台退出未完成。
- 实现时由服务端校验登录平台、开关、可信退出地址和已登记的回跳地址。保留本站退出请求的来源校验，校验回跳状态并防止重复使用。验收覆盖两项开关的不同组合、平台间配置隔离、取消和失败、回跳校验及本站会话失效。参考 [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html#AuthRequest)、[RP-Initiated Logout](https://openid.net/specs/openid-connect-rpinitiated-1_0.html) 和 [OWASP ASVS 5.0.0 的 7.1.3、7.4.1、7.4.4](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x16-V7-Session-Management.md)。

**第 17 条 · [#5907](https://github.com/QuantumNous/new-api/issues/5907) · 已选 C，已实现。** 自定义首页默认继续隔离。管理员可为独立部署、与本站不同源的可信首页开启兼容模式，允许页面使用自己的字体和存储。只对已指定的来源生效，不向嵌入页传递本站登录信息。保持内置首页、Markdown 和其他嵌入页面的现有行为。

另有 [#5215](https://github.com/QuantumNous/new-api/issues/5215) 部分解决。已处理绑定、展示和发现流程，保留用户主动验证和绑定。仅凭相同用户名或邮箱无法证明两个账号属于同一人，未启用自动合并。特定 IdP 的换令牌失败还缺少可复现的配置和非敏感错误码。

## 保留的本地实现

- 共同祖先以来，上游涉及 431 个文件，本地涉及 412 个，两者重叠 58 个。预合并显示 14 个文本冲突。逐文件对照后，未将 fork 独有改造整份回退到祖先或用上游版本覆盖。
- 首页、控制台、消息工作区、排行榜、分组徽标、密钥页和模型广场沿用本地界面。模型价格的兼容修复接入现有卡片、详情抽屉、示例价格、筛选和排序。没有恢复 fork 已移除的 `cached-price-cell.tsx` 与 `pricing-columns.tsx`。
- 用户组与计价组继续独立，保留分组折扣、准入门槛、旧令牌默认组解析以及提交成功后才升组。分数购买使用新订单快照，准入按实际到账额度，购买量升组按折前单位。
- 继续使用本地资金流、媒体任务合并页面和分类日志。内部重试保留给管理员，个人查询、导出和按令牌检索均在分页前排除。历史错误行没有可靠标志，不追溯隐藏。
- 前端复用现有对话框、确认组件、富文本、共享表格、选择器和格式化工具。自定义 OAuth 图标组合已有图标渲染与 HTTPS 图片校验。通用图标入口处理名称或受限地址，业务组件负责提供商预设与加载失败回退。
- 保留本地 Go 1.27.5、模块路径、项目署名和开发工具锁文件。非代码说明中与停机相关的部署要点统一列在下节，未整份替换多语言 README。

## 升级影响

**数据库与部署。** 发布前备份主库和独立日志库，先完成主节点迁移，再让其他节点处理流量。迁移涉及充值到账快照、分数购买单位、统计来源、任务统计、套餐生效与重置、订单核验与交易唯一约束、渠道余额监控、视频任务和 OIDC。登录方式列扩至 70 个字符以容纳完整的自定义平台标识。渠道组列表扩至 2048 字符，单组主键规则不变。SQLite 不需要重建旧列来放宽长度。旧数据不从新规则倒推历史统计。旧待付套餐订单缺少核验快照，处理方式见下。若回滚，先核对升级后新增的订单、分摊、退款和任务写入，避免直接以旧快照覆盖新流水。

现有 Compose 服务请核对实际部署文件的 `stop_grace_period: 3m`。拉取镜像不会改写本机文件。首次切换可使用 `docker compose up -d --timeout 180 new-api` 为旧容器留出排空时间。此次没有操作生产部署。

**CDN 兼容性 [#8748](https://github.com/QuantumNous/new-api/issues/8748)。** 控制台保存模型定价、保存请求策略、切换套餐状态、编辑管理令牌均已从 PATCH 改为 POST，另有 30 个 DELETE 操作提供 POST 路径。后端保留原接口。手动编译时先在 `web/` 执行 `bun run build`，再编译 Go 服务，因为 [main.go](main.go) 会嵌入 `web/dist`。发布后若仍看到 PATCH，请检查旧页面缓存和运行中的服务版本。可在浏览器网络面板确认保存定价发出 `POST /api/option/model_pricing`。其他使用 PUT 的操作仍需 CDN 放行 PUT。

### 套餐收款与旧订单

管理端保留原始定价金额和币种。客户端先使用 `POST /api/subscription/quote`，再将选定的币种和 `quote_version` 连同原选择提交付款。旧客户端需同步更新。用户身份、金额、汇率和发放内容由服务端决定。跨币种使用管理员配置的 USD/CNY 汇率，未接入实时外汇服务，运营方需维护汇率。无效值、超出金额范围或付费金额舍入为零会被拒绝。

| 支付渠道 | 结算币种及价格来源 | 上线核对 |
| --- | --- | --- |
| 钱包 | USD 折算为整数额度 | 同一报价重复确认只开通一次。响应丢失时在原弹窗重试，关闭后重新报价会生成另一笔购买，应先核对记录 |
| 易支付 | CNY | 核对商户、支付方式、有效签名、交易号和实付金额。支持同币种人民币原价 |
| Stripe | USD 或 CNY，按商户 Price 及 `currency_options` 与本地报价取交集 | 支持固定一次性及非按量周期价格。检查结账模式、商品标识、环境及应付金额，回调按整数最小单位核对 |
| Creem | 固定商品自身的 USD 或 CNY | 仅固定含税、无试用、无按量附加和可变金额的商品。一次性与周期类型须与订单一致 |
| Waffo Pancake | USD | 使用已配置店铺、一次性商品和订单价格快照。签名通知或查单结果须匹配购买人、商品及订单 |

- **周期商品有后续扣款风险。** Stripe 与 Creem 仍可使用原来的周期商品。网关按首次结账发放本次购买的权益，后续账单扣款不会自动续期。购买前显示提醒。仅需用户主动续购时，应在支付平台配置一次性固定商品。第 3 条控制同一用户再次下单后的生效时间。
- **升级前核对在途套餐订单。** 缺少原价、实收、商品或权益快照的旧待付套餐单不自动开通，须按商户流水人工核对。更换签名密钥或切换支付环境前也应清点未完成订单。不同已付款订单同时争用最后一个限购名额时只发一份，超限支付须核对和退款。已发放的历史套餐和历史流水不按新价格重算。
- 新订单完成、第三方支付流水和发放权益在同一事务内写入。钱包购买额外校验实时预扣和本节点待写账额，回滚时只补回原计数器。批量记账的多节点需共享可靠的 Redis，避免待写账期间清空计数器。分布式限流和并发同样依赖各节点共用 Redis，未启用 Redis 时只在进程内计数。

### 渠道、调度和站点

- 钱包、套餐和渠道并发上限均可配置，零表示不限制。用户组请求频率填零可关闭该层。模型调度策略未绑定时沿用既有重试、亲和和保活配置。提前发出心跳后，HTTP 状态已提交，后续错误通过流内事件返回。
- 上游模型巡检默认保留人工确认。自动动作只作用于同步加入或管理员明确选择托管的模型。渠道检查间隔填零时沿用系统间隔，定时巡检需要主节点启用 `CHANNEL_UPSTREAM_MODEL_UPDATE_TASK_ENABLED`。手动检测只更新待确认项。通知依赖管理员已配置并启用对应的通知方式。
- MiniMax 使用独立 Admin Key。请在启用前固定并备份 `CRYPTO_SECRET`，所有节点保持一致，未设置时使用 `SESSION_SECRET`。两者都未固定时，重启后原密钥可能无法解密。切换地区须重新录入。查询间隔填零只允许手动查询。New API（60）和 Sub2API（59）沿用普通单密钥余额查询。
- 视频默认保留上游任务编号。同步模式不留存文件。网关转异步时设置 `TASK_VIDEO_STORAGE_DIR`，默认路径为进程工作目录下的 `data/task-videos`。多节点需要共享持久化目录，并使用相同且固定的 `CRYPTO_SECRET`。任务文件链接优先采用 `TaskPublicAddress`，留空时回退到 `ServerAddress`。下载域名及路径须能访问网关，代理须转发签名参数和 Range 请求。原始 MP4/WebM 异步写入文件，单条 `data[].b64_json` 和同步直返在渠道上限内缓冲。按并发量预留磁盘与内存，超时和过期清理由后台任务处理。
- OIDC 统一退出要求 HTTPS 站点地址和与授权端点同主机的 HTTPS 退出端点，在身份平台登记 `https://站点域名/api/user/auth/oidc-logout-return`。仅支持接受 `client_id`、`post_logout_redirect_uri` 和 `state` 的平台。要求 `id_token_hint` 的平台未验证，网关不会为此保留登录时的原始 ID Token。未成功回跳时仍保持本站退出。
- 可信首页只配置独立 HTTPS 源，例如 `https://home.example.org`。仅可信首页在其自身来源使用存储和字体。其余嵌入页沿用默认隔离。勿将登录凭据写入首页地址。

### 其他升级影响

- [密钥页](web/src/features/keys/components/api-keys-table.tsx)在列表、搜索或详情失败时提供原地重试，保留筛选和编辑内容。分组信息暂时不可用时仍能看列表，在设置重新加载成功前禁止保存。后台在[新建和修改](controller/token.go)时校验到期时间。旧记录中的异常日期不改写，仍可停用。下次编辑须明确选择日期或“永不过期”。

| 项目 | 默认或变化 | 上线核对 |
| --- | --- | --- |
| 普通钱包预留 #8368 | 对明确的输出上限预留增量，按实际用量退差 | 余额较低且请求上限很大时会提前拒绝。信任额度、未声明上限、订阅或额外工具费仍不构成硬上限 |
| 订阅差额 #6911 | 结算先用到套餐上限，再按原有回退许可分摊钱包 | 允许回退时可能产生钱包欠款。新任务按提交时偏好，旧任务不补扣。详情区分两部分 |
| 订阅重置 #8150 | `monthly` 维持每月 1 日。可选 `billing_month` 按生效日及时刻逐月计算 | 小月取月末，后续恢复原日，到期时刻不重复发放 |
| 支付与分组 | Stripe、Creem 等以订单快照兑现，手工补单与回调一致 | 已有单价和分组设置继续生效。显示汇率不直接决定实付 |
| xAI 工具 #6230 | 旧回执 `x_search_calls` 可使用已有工具价格 `x_search` 或 `x_search:grok*`，每千次计价，无内置旧价 | 上报帖子或资料时只按 `x_search_posts` 与 `x_search_profiles` 计量，显式零有效。xAI 的同名服务端工具不再按客户端函数重复计数 |
| DeepSeek 假日 | 分时内置价共用 [离线日历](pkg/billingexpr/holiday-cn.json) | 运营自定义表达式不被改写。后续年份按仓库日历更新脚本维护 |
| 邮箱验证码与找回 | 注册和重置使用共享主库 `auth_flows`、用途隔离、10 分钟有效、累计错误 5 次后失效、原子单次领取 | 集群需共用主库及相同 `SESSION_SECRET`。切换前进程内签发的码与链接需重新申请，避免长时间混用新旧节点 |
| `EMAIL_VERIFICATION_RATE_LIMIT`、`EMAIL_VERIFICATION_RATE_LIMIT_DURATION` | 每 IP 和归一收件地址默认各 2 次 / 30 秒 | 注册和找回共用收件地址预算。多节点共享计数需 Redis，失联时退回进程内限制 |
| `RELAY_RESPONSE_BODY_TIMEOUT` | 非 SSE 响应体单次读取超时默认 1800 秒，0 禁用 | 与等待响应头和流式超时独立，非整次请求的时限 |
| `MAX_RESPONSES_BODY_MB` | 非流式 Responses JSON 和 Claude 缓冲响应默认 128 MB，0 禁用 | 大响应超过上限会失败。此项没有限制进程总内存 |
| `SQL_DSN_USER`、`LOG_SQL_DSN_USER` | 可选，MySQL 含冒号的用户名可在 DSN 外单独给出 | DSN 保留占位用户名和原认证配置。日志库单独设置 |
| `PLUGIN_CONCURRENCY`、`PLUGIN_MAX_PARKED`、`PLUGIN_IDLE_POOL_SIZE` | 默认均为 0。并发按 GOMAXPROCS 取 8 到 32，挂起上限取 max(64, 并发 × 4)，空闲容量跟随并发 | 均为单个插件的限制。内联媒体读取权限按实例控制 |
| `WorkerRequiredEnabled` | 默认关闭 | 开启且缺少 Worker 时阻止受控下载、Webhook、Bark 和 Gotify，不代表全局网络出口限制 |
| Claude 缓存键 | 按渠道选择配置 `context:claude_prompt_cache_key` 到 `json:prompt_cache_key` | 仅在兼容目标上启用。不会自动给所有请求附加缓存键 |

其余变量见 [.env.example](.env.example)。消费日志中 Claude 的总输入统计包含去重后的缓存部分，保留未缓存明细，扣费仍按分类计算。新任务按提交时段调整净用量，独立流水保留每次变更。旧数据缺少来源、重试或统计时段时不做推测性回填。

## 验证记录

### 17 条决策的专项验证

使用临时本地数据库。SQLite 3.50.4、MySQL 8.0.40、PostgreSQL 17.6 均通过下列专项中适用的三库分支。数据库测试设置 `TEST_MYSQL_DSN` 和 `TEST_POSTGRES_DSN` 指向隔离库，独立日志使用对应测试日志库。Redis 场景分别使用 miniredis 和独立的 Redis 8.2.2 实例。支付平台、商业模型及身份平台使用本地测试或模拟响应。实际执行的重点命令如下。

```sh
go test -v -count=1 -timeout 8m ./model ./controller -run 'Test(SubscriptionSettlementDatabaseMatrix|SubscriptionQuoteRequiresNewConfirmation|SubscriptionCheckoutRejectsInvalidRequests|Stripe.*|Creem.*|Epay.*|Waffo.*|Pancake.*|SubscriptionPayment.*|SubscriptionPrices.*)$'
go test -v -count=1 -timeout 12m ./controller -run '^Test(ListModels.*|ModelCatalogsHonorTokenLimits|ModelManagementDatabaseMatrix|VendorManagementDatabaseMatrix|ModelSquare.*)$'
go test -count=1 -timeout 8m -v ./model ./controller -run '^Test(RequestPolicyDatabaseMatrix|RequestPolicyRoutingDatabaseMatrix|ChannelAffinityRetryPriorities)$'
go test -v -count=1 -timeout 8m ./controller -run '^TestPricingGroupRateLimitOptionsDatabaseMatrix$'
go test -count=1 -timeout 4m -v ./router -run '^Test(DashboardPOSTAliases|DashboardPOSTAuthorizationAndAudit|RelayRequestLimitsAcrossSubmissionRoutes|RequestPluginsOnMidjourneySubmissions)$'
# 真实 Redis 复测的临时 overlay 仅将两个测试客户端指向隔离实例的不同逻辑库
go test -overlay "$td/overlay17redis.json" -v -count=1 -timeout 8m ./model ./middleware -run '^Test(SubscriptionSettlementDatabaseMatrix|AccountAndChannelLimits|ModelRateLimitCountsConfiguredGroupsSeparately|ModelRateLimitStreamFailuresDoNotConsumeSuccessLimit|ModelRateLimitReservesConcurrentSuccessAdmission|ModelRedisRateLimitUsesUTCRegardlessOfLocalTimezone)$'
go test -count=1 -v -timeout 4m ./model -run '^TestRefundSubscriptionPreConsumeDatabaseMatrix$'
go test -v -count=1 -timeout 4m ./controller -run '^TestDeleteRedemptionBatch$'
# 分别在 TEST_TASK_DB_DIALECT=sqlite、mysql、postgres 下运行
go test -timeout 8m -count=1 -v ./controller -run '^Test(MiniMaxRegionalBalance|UpstreamMissingModelLifecycle|GatewayVideoDeliveryDatabase|ImmediateTaskSettlementDatabase|StructuredTaskRetryDatabase)$'
go test -count=1 -timeout 8m -v ./controller -run '^Test(LegacyVideo.*|TaskArtifact.*|TaskListsOmitPersistedSnapshot|GetTask.*|DashboardTaskArtifacts.*|DisabledArtifactStorePreservesPluginUpstreamContent|GatewayVideoDeliveryDatabase|ExecuteTaskSubmission.*|ImmediateTaskSettlementDatabase|StructuredTaskRetryDatabase)$'
go test -count=1 -timeout 8m -v ./model -run '^Test(JSONColumn.*|UnfinishedTaskQueriesDatabaseMatrix|GetTaskForProtocolObservationScopesOwnerAndPlatform|Task.*|Snapshot.*)$'
# 审计专项另设 AUDIT_MYSQL_DSN、AUDIT_POSTGRES_DSN，同库和独立日志库各验证一次
go test -v -count=1 -timeout=12m ./controller -run '^Test(APITokenAuditDatabaseMatrix|GetAllTokensMasksKeyInResponse|SearchTokensMasksKeyInResponse|UpdateTokenMasksKeyInResponse|GetTokenMasksKeyInResponse|GetTokenKeyRequiresOwnershipAndReturnsFullKey|TokenAllowUserQuotaQueryOnCreateAndUpdate|TokenAutoMigrateUsesVarchar128KeyColumn)$'
# 分别在 TEST_SECURITY_DIALECT=sqlite、mysql、postgres 下运行
go test -v -count=1 -timeout 8m ./controller -run '^Test(AuthLogoutSessionBinding|OIDCLogoutProviderIsolationAndFailure)$'
go test -count=1 -timeout 8m ./controller ./relay/channel/claude -run '^Test(ClaudeRefusalBilling|ChatAndClaudeEmptyFailureBilling)$'
# 另设 TEST_RESPONSES_SQL_DSN、TEST_RESPONSES_LOG_SQL_DSN，分别使用独立的 MySQL 与 PostgreSQL 日志库
go test -v -count=1 -timeout 10m ./controller -run '^TestChatAndClaudeEmptyFailureBilling$/^claude_(billed|waived)_refusal$'
```

[任务重试回归](controller/relay_task_plugin_test.go) 已去掉单连接 SQLite 的旧跳过条件。三库都确认最终失败时退回套餐及令牌额度，重试成功后重复结算不多扣。[退款事务回归](model/subscription_reset_test.go) 还验证退款状态写入失败时一起回滚。全量测试时发现批量删除兑换码用例与其他测试共用用户表，改用[独立的主库测试表](controller/redemption_batch_test.go)后，空库及已存在其他用例数据的 MySQL、PostgreSQL 均通过，原表保留。日志仍经独立连接写入和核对。

OIDC 补充核对 [ASVS 5.0.0 会话管理](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x16-V7-Session-Management.md) V7.1.3、V7.4.1、V7.4.4，参考下文 OWASP 指南和第 16 条的 OIDC 规范。验证来源、本地会话失效、平台隔离、最长平台名、浏览器绑定、取消、错误、过期及重复回跳。未接入外部身份平台。

### 双网关与浏览器联调

- 两个本地网关进程共用 SQLite、Redis 8.2.2 和本地模拟的 OpenAI 接口。钱包和套餐请求持续 65 秒后，另一进程仍按各自并发限制、渠道总量返回 429。释放后均恢复为 200。钱包与套餐各实际扣除 1350 额度单位，受限请求未多扣。另将成功次数设为 1，确认进行中及成功后另一进程均拒绝同账号请求，其他账号正常。
- Playwright 使用 Chromium 151.0.7922.34 访问本地构建。创建定价 ¥70、并发 13、允许用户选择生效方式的套餐。汇率为 7 时，钱包两次购买均实扣 10 美元，核对两条 1000 美分订单、余额变化及立即生效和顺延的衔接。第一次扣款成功后模拟响应丢失，原弹窗重试沿用原订单，两次购买合计只扣 20 美元。修改套餐状态和调度策略后重载，核对模型默认、计价组覆盖、双键亲和、重试、心跳和用量设置。
- 双标签页复测改价和改汇率。购买弹窗打开后，管理员将价格从 ¥70 改为 ¥77，同时修改名称和额度。旧报价被拒绝，重读弹窗与列表均显示新信息。重新确认后按汇率 7 实扣 11 美元，发放 1100 万额度单位。另一组保留原价 ¥70，将汇率从 7 调至 8，钱包显示扣款 ¥70，重新确认后实扣 8.75 美元。两个场景均比对了订单快照、余额和权益，拒绝旧报价时均无订单或扣款，重新确认各产生一单。
- 浏览器另查用户组并发和请求数、计价组频率、渠道并发、拒答计费、摘要、视频和模型缺失设置的保存及重载。验证输入小数被拦截、错误字段跨标签定位、切回手动或原生模式后仅保存有效配置。MiniMax 使用测试值，界面未回显，数据库与日志未出现明文。内置 OIDC 仅打开切换账号后，统一退出仍关闭。
- 在浏览器拦截 PATCH 和 DELETE 后，原先使用 PATCH 的四处操作均通过 POST 保存。模型定价走 `/api/option/model_pricing`，请求策略走 `/api/option/request_policy`，套餐启停走 `/api/subscription/admin/plans/:id/status`，管理令牌改名走 `/api/user/access_tokens/:id/update`。用临时测试记录确认改名后权限未变。30 个 DELETE 操作均已核对前端路径并用[路由测试](router/access_token_scope_test.go)验证 POST 兼容入口。供应商改名后，列表与详情中的 `owned_by` 同步更新。独立三站点模拟验证可信首页的字体、存储、主题与跨站重定向拦截。未接入外部 CDN。

- 用本地生成的 96 × 54 WebM 在浏览器中验证预览、HTTP 206 分段读取、文件名和逐字节下载。另用没有视频帧的样本验证解码失败提示，更新文件后在原弹窗重试可正常预览。过期和未留存的结果无下载入口。模拟任务结果和套餐报价首次返回 500，两个弹窗均可原地重试。SQLite 中分别使用原生 BLOB 和手工导入的 TEXT 任务快照，下载后原快照不变。
- 英文桌面和简体中文手机视口（390 × 844）分别模拟密钥列表、搜索、分组、详情及模型列表返回 HTTP 500。窄屏下重试和列表页面没有横向溢出。保留搜索条件和修改中的名称，详情失败及日期异常时禁止保存。异常记录可先停用，再将到期时间改为一天后。按新名称精确搜索并重载，核对数据库中额度为 500003，停用状态和模型限制不变。列表和详情均返回脱敏值，原密钥未变且未出现在网关日志中。

### 构建和回归

- 在 `relaykit`、`pluginkit`、`tokenkit` 和仓库根目录分别使用 Go 1.27.5，设置 `GOWORK=off`、`GOMAXPROCS=4`、`CGO_ENABLED=0`。每处执行 `go build ./...`、`go vet -p 3 ./...` 和 `go test -count=1 -p 3 -timeout 15m ./...`。四处构建、静态分析及测试通过。根模块 53 个有测试的包，relaykit 13 个，pluginkit 和 tokenkit 各 1 个。
- 前端使用 Bun 1.4.4，在 `web` 执行 `bun run build:check` 和 `bun run test --testTimeout=30000 --maxWorkers=4`。生产构建及类型检查通过。全量测试 266 个文件，3238 个用例通过。本轮业务决策和增量修复涉及的 81 个 TypeScript 文件通过 `bunx oxlint` 和 `bunx oxfmt --check`。对 137 个 Go 文件执行 `gofmt -l`，无待格式化文件。
- 前一阶段在 Chrome 159.0.8154.113 中使用本地双站点回调，开启及关闭 COOP 时分别验证绑定和身份确认，四种组合通过。全量测试曾出现插件登录对话框先显示成功、后触发完成回调的时序差异。相关用例改用 `waitFor` 验证回调一次。
- 前一阶段的 Linux amd64 发布构建设置 `GOOS=linux GOARCH=amd64 GOAMD64=v1 CGO_ENABLED=0`，使用 moejs 的 `default.pgo` 和发布链接参数。QEMU 11.2 模拟无 AVX 的 Westmere CPU，`new-api --version` 返回 0。
- 插件合同已对照 [API v1](pluginkit/v1.md)、[schema](pluginkit/v1.schema.json) 与 [类型](pluginkit/v1.d.ts)。新增数字项分别使用“语音转写单价”和“图片生成补差单价（2K 以上）”及对应英文，单位独立，未在说明中填单价数字。
- 七份语言文件各由 8264 增至 8476 项，前一阶段增加 45 项，本次业务决策和增量修复增加 167 项，无丢键。七语新增占位符一致，未翻译项与业务决策实施前相同。下表使用相同工具对比本地基线提交 `8ee14a2c7` 与本次结果。以下五项全仓检查仍返回非零，按文件、规则及级别比较未新增失败项。保留无关文件和项目版权信息。

| 在 web 下执行 | 基线 | 本轮 | 涉及本轮文件 |
| --- | ---: | ---: | --- |
| `bun run lint` | 237 错误、62 警告 | 199 错误、51 警告 | 无 |
| `bun run lint:plugins` | 4 错误、13 警告 | 4 错误、13 警告 | 7 条原有警告 |
| `bun run format:check` | 41 文件 | 28 文件 | 已有的 `scripts/sync-i18n.mjs` |
| `bun run format:plugins:check` | 4 文件 | 3 文件 | 无 |
| `bun run copyright:check` | 26 文件 | 26 文件 | 6 个原有文件 |

### 数据库

使用临时隔离实例、测试数据和独立日志库。每种主库均走全新建库及从 [v1.0.0-rc.53](https://github.com/QuantumNous/new-api/releases/tag/v1.0.0-rc.53)（`014325359`）升级两条路径。该版本是本轮核对的最新发布版。升级库先由旧版初始化，再写入用户、令牌、双因素、订单、订阅、预扣、旧任务、渠道、选项和日志等样本。两条路径均用新代码启动三次，跨进程检查 `model.InitDB()` 与 `model.InitLogDB()`。逐轮比对表列、索引和约束，检查样本字段、默认值和唯一性，确认重复迁移无漂移。

| 引擎 | 新库 | 升级 | 主库 / 日志库元数据条目 |
| --- | --- | --- | --- |
| SQLite 3.50.4 | 通过 | 通过 | 180 / 24 |
| MySQL 8.0.40 | 通过 | 通过 | 763 / 74 |
| PostgreSQL 17.6 | 通过 | 通过 | 741 / 68 |
| ClickHouse 26.8.80.15，仅日志 | 通过 | 通过 | 独立日志库另测，使用仓库内 rc.33 旧结构夹具 |

最后一列为本次三库迁移验证中各引擎输出的元数据条目数。SQLite 比较建表和索引定义，MySQL 与 PostgreSQL 比较列、索引及约束，仅在同一引擎的多次启动间对比。ClickHouse 记录来自前一阶段，本轮业务决策未修改其表结构，未重跑 ClickHouse。三种主库均验证渠道组 1465 字符往返、钱包及订阅分摊与回滚、并发结算、令牌更新、退款幂等、邮件码跨实例领取及撤销、TOTP 重放拒绝、支付重复回调、任务统计跨时段调整和日志筛选。MySQL 另验证带冒号的账号连接主库与日志库。四种日志库均验证个人及管理范围、重试可见性、导出、模型净消费和故障返回。

**实际执行方式。** 下列测试仅对临时空库执行，按包和数据库类型隔离，未读取或导入站点数据。连接值不入文档。通用测试使用 `TEST_MYSQL_DSN`、`TEST_POSTGRES_DSN` 及对应 `TEST_MYSQL_LOG_DSN`、`TEST_POSTGRES_LOG_DSN`。切换方言时分别设 `TEST_TASK_DB_DIALECT`、`TEST_SECURITY_DIALECT`、`TEST_MANAGE_USER_DIALECT` 为 `mysql` 和 `postgres`。日志专项使用 `AUDIT_MYSQL_DSN`、`AUDIT_POSTGRES_DSN`、`AUDIT_CLICKHOUSE_DSN`，专项付款使用 `TEST_FIXED_*`，性能指标使用 `TEST_PERF_*`。

```sh
go test -v -count=1 -timeout=12m ./controller -run '^TestDeleteRedemptionBatch$'
go test -v -count=1 -timeout=12m ./controller -skip '^TestDeleteRedemptionBatch$'
go test -v -count=1 -timeout=12m ./model
go test -v -count=1 -timeout=12m ./service
go test -v -count=1 -timeout=12m ./middleware
go test -v -count=1 -timeout=12m ./pkg/perf_metrics
go test -v -count=1 -timeout=18m ./controller -run '^Test(AuditDatabaseMatrix|IndependentAuditLogStores|LogExportDatabaseMatrix|APITokenAuditDatabaseMatrix)$'
go test -v -count=1 -timeout=18m ./service -run '^TestFixedPriceBillingDatabaseMatrix$'
go test -v -count=1 -timeout=18m ./model -run '^Test(ScheduledChannel|ChannelPlugin|UpdateChannelPlugin|TaskPluginCredential)'
go test -v -count=1 -timeout=18m ./middleware -run '^Test(PrepareTaskPlugin|RouteTaskPlugin|PinTaskPlugin)'
go test -v -count=1 -timeout=18m ./controller -run '^Test(ImmediateTaskSettlementDatabase|StructuredTaskRetryDatabase|SecurityAccount|SecurityEnrollment|ManageUserQuota|PasskeyStatusReflectsRegistrationPolicy|UpdateUserSettingKeepsWhatTheRequestLeavesOut|ListTaskPlugins|TaskPluginRuntime)'
go test -v -count=1 -timeout=10m ./controller -run '^TestLogExportDatabaseMatrix$'
go test -count=1 -timeout=7m ./controller -run 'TestChannelHealthRecoversOnlySuccessful|TestChannelRetryFollowsPriority|TestRelayPanicAfterReservation|TestExplicitOutputWalletReservation|TestAddChannelReturnsCreatedIDs'
```

上述分包测试均通过，按方言专项每种执行 4 个 model、39 个 middleware、69 个 controller 测试或子测试。渠道与钱包专项另使用 `TEST_CHANNEL_SQL_DSN`、`TEST_RESPONSES_SQL_DSN` 和 `TEST_RESPONSES_LOG_SQL_DSN`。未配置某引擎时跳过的数据库分支另用对应引擎专项覆盖。ClickHouse 在无外网网卡的 Linux 临时虚拟机运行，编译命令为 `GOOS=linux GOARCH=amd64 GOAMD64=v1 CGO_ENABLED=0 go test -c -o controller-retry.test ./controller`，在虚拟机内执行 `/controller.test -test.v -test.timeout 20m -test.run '^Test(IndependentAuditLogStores|LogExportDatabaseMatrix)$/^clickhouse$'`。

本轮另用临时驱动在发布版和当前源码目录分别执行 `go build -o released.exe released.go`、`go build -o current.exe current.go`。增加[任务快照读取兼容](model/task.go)后，执行 `go build -o current-json.exe current.go` 再跑两条路径，确认主库、日志库元数据不变，SQLite 原生读写仍使用 BLOB。[旧视频回归](controller/task_generic_test.go)另覆盖 TEXT 导入。两种安装路径各启动三次，核对旧会话、长平台标识、旧套餐原始币种与余额、旧任务、订单快照和交易唯一性。前一阶段的迁移对照也使用临时驱动，旧版和新版分别执行 `go build -o release-matrix.exe release-matrix.go`、`go build -o current-matrix.exe current-matrix.go`，由 `python matrix.py audit10_` 在隔离库按“旧版写样本（仅升级）→ 新版初始化 → 业务写入 → 重启核验”执行。临时驱动、实例、DSN 和数据不随仓库交付。验证依据限于上述版本，没有测试所有支持版本组合。

### 认证与验证边界

依据 [OWASP ASVS 5.0.0](https://github.com/OWASP/ASVS/tree/v5.0.0/5.0/en) 核对 [V2.2.1–2](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x11-V2-Validation-and-Business-Logic.md)、V3.5.1–3、V6.3.1、V6.4.3、V6.5.1–5、V6.5.8、V6.6.2–3、V7.2.4、V7.4.1–4、V7.5.1–3、V8.2.1–3、V8.3.1，参照 [认证](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)、[会话](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)、[多因素](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html)、[找回密码](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html)、[密码存储](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)、[OAuth2](https://cheatsheetseries.owasp.org/cheatsheets/OAuth2_Cheat_Sheet.html) 和 [CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) 指南。

- [共享邮件凭证测试](model/auth_flow_test.go) 检查用途隔离、重发失效、过期、错误次数、并发领取及授权版本变更。[认证器测试](model/user_authentication_test.go) 覆盖绑定、登录及失效的认证器。服务端校验保持独立于 UI。注册验证码和重置凭证使用邮箱 HMAC 与加盐校验值。审计记录不应包含可用凭据。
- [敏感操作测试](controller/security_enrollment_test.go) 和 [会话测试](controller/auth_session_test.go) 复核身份、动作及会话绑定、来源、过期、重放与退出范围。找回密码保留原有随机生成并展示新密码的交互，自选新密码及其客户端兼容方案需另行评审。
- [密钥管理回归](controller/token_test.go)在三种主库下验证创建、更新有效期边界、失败审计、归属与脱敏。到期时间以 Unix 秒表示，`-1` 表示永不过期，保留原有零值语义。服务端拒绝小于 `-1` 或超过浏览器日期上界的输入，单独切换状态不改变到期时间。审计测试自行初始化旧管理令牌过渡期，避免单跑依赖其他测试顺序。
- 公开问题中缺少环境、请求或服务商证据的部分不作根因认定。未用真实 IdP、外部 SMTP、支付资金、商业模型账号、io.net 付费容器或外部 vLLM 实例联调。真实长时间生产 OOM 和特定站点的断流未复现。以上是变更范围内的验证记录，不构成整站 ASVS 合规认证。

## 提交清单

“功能”表示移植上游功能，“纳入”包括修复和所需的配套变更，“适配”表示在本地实现中保留相应行为。以最终行为为准，未逐个复制上游提交。共 12 个功能、58 个纳入、16 个适配、1 个确认不移植、6 个跳过。跳过的发布门禁依赖上游自己的插件市场，Linux 无 AVX 修复已单独保留。

| 上游提交 | 原类型 | 处置 | 内容 |
| --- | --- | --- | --- |
| [2bd23b463](https://github.com/QuantumNous/new-api/commit/2bd23b463c1d5d390d812975a8cf4e168361ae46) [PR 8743](https://github.com/QuantumNous/new-api/pull/8743) | fix | 纳入 | Responses 转 Claude 的非流式工具参数保留数字精度 |
| [721a431f2](https://github.com/QuantumNous/new-api/commit/721a431f2c59d8f69b0f5121c6e965427b05dceb) [PR 8871](https://github.com/QuantumNous/new-api/pull/8871) | fix | 纳入 | 工具调用增量中省略缺失的类型，避免补入空值 |
| [c45110eb2](https://github.com/QuantumNous/new-api/commit/c45110eb21932760f03ea7078245322ff98b546c) [PR 8624](https://github.com/QuantumNous/new-api/pull/8624) | fix | 适配 | 高级自定义渠道的视频端点识别，保留本地按模型过滤，补入上游测试 |
| [06d1b71de](https://github.com/QuantumNous/new-api/commit/06d1b71dee9c73b632ad6082d982b5d2cea1b4ab) [PR 8849](https://github.com/QuantumNous/new-api/pull/8849) | fix | 纳入 | 宿主机 CPU 占用剔除 iowait |
| [f8c61286e](https://github.com/QuantumNous/new-api/commit/f8c61286e451c44d2f0020d2155593b506647bea) [PR 8853](https://github.com/QuantumNous/new-api/pull/8853) | fix | 纳入 | 豆包 OpenAI 图片响应保留图层信息 |
| [211c37e8e](https://github.com/QuantumNous/new-api/commit/211c37e8eb17dca3e315763ade37d08476476556) [PR 8674](https://github.com/QuantumNous/new-api/pull/8674) | feat | 功能 | Seedance 2.6、2.6 Flash 与 Seedream 5.5 大图及补差用量 |
| [51e3b48e0](https://github.com/QuantumNous/new-api/commit/51e3b48e0c4a437403e8363d837457bcc1096a51) [PR 8351](https://github.com/QuantumNous/new-api/pull/8351) | feat | 功能 | Seedance 2.5 Flash 路由与参数 |
| [2f5262d56](https://github.com/QuantumNous/new-api/commit/2f5262d56c07c3735c92f230484757e62d068005) [PR 8851](https://github.com/QuantumNous/new-api/pull/8851) | fix | 纳入 | 渠道按标签搜索时按标签分页 |
| [9fd2b450f](https://github.com/QuantumNous/new-api/commit/9fd2b450fc1704a7c429abe078403ec76b760071) [PR 8842](https://github.com/QuantumNous/new-api/pull/8842) | perf | 跳过 | 内联媒体扫描改用 moego 的性能优化 |
| [ec2452faf](https://github.com/QuantumNous/new-api/commit/ec2452faf70d9e509802b74db01022f671c55d7e) [PR 8836](https://github.com/QuantumNous/new-api/pull/8836) | fix | 纳入 | 禁用内置回复检查时跳过无用缓冲 |
| [def9153f5](https://github.com/QuantumNous/new-api/commit/def9153f5a2d014e574b9121cfcb010bf553b919) [PR 8844](https://github.com/QuantumNous/new-api/pull/8844) | fix | 适配 | 为 CDN 易拦截的控制台操作增加 POST 别名，旧接口及授权要求保留 |
| [2bca76e42](https://github.com/QuantumNous/new-api/commit/2bca76e42ca5d420dfbede0c9ff7a4bbbdcd5bf5) [PR 8790](https://github.com/QuantumNous/new-api/pull/8790) | fix | 适配 | 模型广场按渠道绑定过滤同名任务服务商，沿用卡片和详情抽屉 |
| [e38e883f7](https://github.com/QuantumNous/new-api/commit/e38e883f78fb60ab6c107146f6055ca72a13a627) [PR 8791](https://github.com/QuantumNous/new-api/pull/8791) | fix | 适配 | 缺省普通价不再遮盖任务价，沿用本地分组折扣与排序 |
| [5c74c2039](https://github.com/QuantumNous/new-api/commit/5c74c203955d63725797035e4ea67ec7406af7fb) [PR 8792](https://github.com/QuantumNous/new-api/pull/8792) | fix | 适配 | 管理列表区分默认价和服务商独立价 |
| [dbab440a1](https://github.com/QuantumNous/new-api/commit/dbab440a1c257aef6e6418b2eb83a015c505d81f) [PR 8835](https://github.com/QuantumNous/new-api/pull/8835) | fix | 纳入 | 依照实际端点和模型决定显式缓存标记能否发送 |
| [5fde6b4f9](https://github.com/QuantumNous/new-api/commit/5fde6b4f98f591dea6aa0c19eb27c9fb39d6e6e7) [PR 8832](https://github.com/QuantumNous/new-api/pull/8832) | fix | 纳入 | 保留三种协议转换中的工具调用和缓存提示 |
| [3a4325fe5](https://github.com/QuantumNous/new-api/commit/3a4325fe5dd9149f1a051ea75094b734a257967f) [PR 8831](https://github.com/QuantumNous/new-api/pull/8831) | fix | 纳入 | 保留工具缓存边界，报告无法传递的指令媒体 |
| [dd24eaedb](https://github.com/QuantumNous/new-api/commit/dd24eaedb0d80deff7b15138cf48877b71b0954e) [PR 8830](https://github.com/QuantumNous/new-api/pull/8830) | fix | 纳入 | 移动端组合框下拉列表避开输入框 |
| [87b5d00d0](https://github.com/QuantumNous/new-api/commit/87b5d00d0405600474104470b67ad66e19bb1c5a) [PR 8807](https://github.com/QuantumNous/new-api/pull/8807) | fix | 纳入 | 本机任务预扣失败不转为上游重试 |
| [2b3f3b41e](https://github.com/QuantumNous/new-api/commit/2b3f3b41ec9757064e11738a62e61c6490b954f3) [PR 8625](https://github.com/QuantumNous/new-api/pull/8625) | fix | 纳入 | 禁止缓存控制台 HTML |
| [c88f604e4](https://github.com/QuantumNous/new-api/commit/c88f604e426bb52b6b2b5701b2a7521123969e53) [PR 8818](https://github.com/QuantumNous/new-api/pull/8818) | fix | 纳入 | DeepSeek 分时计价接入中国假日快照，前后端及 Docker 构建共用 |
| [3597697de](https://github.com/QuantumNous/new-api/commit/3597697de64e0b5a58ffb9ade4609c5cddb009e3) [PR 8824](https://github.com/QuantumNous/new-api/pull/8824) | fix | 纳入 | 拒绝历史和缓存边界的有损转换策略 |
| [45b004dd4](https://github.com/QuantumNous/new-api/commit/45b004dd4b4f7bcf23b181fe13e12106edcd9b42) [PR 8697](https://github.com/QuantumNous/new-api/pull/8697) | fix | 纳入 | 公告标为已读后重新计算未读数量 |
| [039c840a0](https://github.com/QuantumNous/new-api/commit/039c840a01667cf2b2c6f0af4f3551954fa07fa3) [PR 8661](https://github.com/QuantumNous/new-api/pull/8661) | fix | 适配 | 自动渠道测试遵循 Chat 转 Responses 策略并结合映射后的模型 |
| [75c398569](https://github.com/QuantumNous/new-api/commit/75c398569f41b81d8a842abee7af00354e27665a) [PR 8771](https://github.com/QuantumNous/new-api/pull/8771) | fix | 纳入 | Responses WebSocket 首字计时排除元数据 |
| [c37c02cfe](https://github.com/QuantumNous/new-api/commit/c37c02cfe05342fb68afe7b14b2289a78fdd47e2) [PR 8663](https://github.com/QuantumNous/new-api/pull/8663) | chore | 跳过 | Vitest 开发依赖版本调整 |
| [c5f9217ba](https://github.com/QuantumNous/new-api/commit/c5f9217ba9229a629056eb1c7070f9c8964a5e9c) [PR 8653](https://github.com/QuantumNous/new-api/pull/8653) | fix | 纳入 | 模型绑定渠道表显示渠道类型名称 |
| [1f8965e57](https://github.com/QuantumNous/new-api/commit/1f8965e57d86faa1231e520ddbaac22167224a27) [PR 8643](https://github.com/QuantumNous/new-api/pull/8643) | fix | 适配 | 控制台复用现有翻译键，七语言对齐 |
| [32ce8e991](https://github.com/QuantumNous/new-api/commit/32ce8e9914e5d767d2dfe8b10cbbf51150607db8) [PR 8560](https://github.com/QuantumNous/new-api/pull/8560) | perf | 跳过 | 渠道路由缓存排序性能优化，另按 #6095、#6510 修正优先级和权重 |
| [cc37ebce7](https://github.com/QuantumNous/new-api/commit/cc37ebce74bf5f80827ca8c9e9aed88b6ceaef96) [PR 8779](https://github.com/QuantumNous/new-api/pull/8779) | fix | 纳入 | Gemini、Ollama 工具响应保留截断原因 |
| [1a9a215e7](https://github.com/QuantumNous/new-api/commit/1a9a215e71eda35ecc6da49f67af2882a72f30b1) [PR 8143](https://github.com/QuantumNous/new-api/pull/8143) | fix | 纳入 | 输入音频 MIME 防止重复 audio/ 前缀 |
| [6b4273959](https://github.com/QuantumNous/new-api/commit/6b42739597f2a753bde67c6558243845134af979) [PR 8731](https://github.com/QuantumNous/new-api/pull/8731) | chore | 跳过 | Electron 开发依赖锁文件升级 |
| [47c245266](https://github.com/QuantumNous/new-api/commit/47c24526664ac48bb851670f39020f603bc1064b) [PR 8827](https://github.com/QuantumNous/new-api/pull/8827) | fix | 纳入 | 兼容末帧不完整的 MP3 |
| [ebecf2be2](https://github.com/QuantumNous/new-api/commit/ebecf2be21045e0ec392b182ce5c2f324d0a06dd) [PR 8820](https://github.com/QuantumNous/new-api/pull/8820) | fix | 纳入 | Claude 与 OpenAI 转换保留提示缓存边界 |
| [6a39352e3](https://github.com/QuantumNous/new-api/commit/6a39352e3877376fc2b833503d34a0217c18b3e4) [PR 4150](https://github.com/QuantumNous/new-api/pull/4150) | feat | 功能 | 可选的 Claude 会话缓存键映射，默认不改写 |
| [b0bd33edb](https://github.com/QuantumNous/new-api/commit/b0bd33edb82056855be8c22e3ff70795498cbc51) [PR 8817](https://github.com/QuantumNous/new-api/pull/8817) | fix | 纳入 | 将 Messages 缓存边界转换给支持的 OpenAI 端点 |
| [78a63db1d](https://github.com/QuantumNous/new-api/commit/78a63db1d35e0cbd31213652ad813648042a7f81) [PR 8382](https://github.com/QuantumNous/new-api/pull/8382) | fix | 纳入 | Responses 显式缓存边界转原生 Claude |
| [d95c05659](https://github.com/QuantumNous/new-api/commit/d95c05659af6cd1e4d568bc73cccc5dbe80a85f3) [PR 8376](https://github.com/QuantumNous/new-api/pull/8376) | fix | 纳入 | OpenAI 协议互转保留缓存控制 |
| [6dc37c482](https://github.com/QuantumNous/new-api/commit/6dc37c4824eac38c146e287104517a61d866a8a5) [PR 8297](https://github.com/QuantumNous/new-api/pull/8297) | feat | 功能 | Claude 转 Chat 保留 cache_control |
| [d95323c26](https://github.com/QuantumNous/new-api/commit/d95323c269f022b0a9c054d28b8560ac601783b4) [PR 5991](https://github.com/QuantumNous/new-api/pull/5991) | fix | 纳入 | OpenRouter Chat 上保留 Messages 缓存提示 |
| [39be81d53](https://github.com/QuantumNous/new-api/commit/39be81d536131002a69e21e3aba77058f9eaa34a) [PR 8811](https://github.com/QuantumNous/new-api/pull/8811) | fix | 纳入 | 校验 Claude 工具完成状态，保留 Responses 流的真实终态 |
| [9f90e3368](https://github.com/QuantumNous/new-api/commit/9f90e336892c37fa7b7db89b0f1fdad48eb3a207) [PR 8810](https://github.com/QuantumNous/new-api/pull/8810) | perf | 跳过 | CI 条件跳过与并发测试分片 |
| [7c2758ead](https://github.com/QuantumNous/new-api/commit/7c2758eadae0e335c3aa88d21e9cdff81a80393e) [PR 8806](https://github.com/QuantumNous/new-api/pull/8806) | fix | 纳入 | 修复 Responses 转 Chat 的 JSON Schema 层级 |
| [6190ceaf7](https://github.com/QuantumNous/new-api/commit/6190ceaf7a416f2cec75080843810af9d0e629f8) [PR 6691](https://github.com/QuantumNous/new-api/pull/6691) | fix | 纳入 | 仅向 OpenRouter 的 Claude 模型发送相应缓存标记 |
| [2f085577c](https://github.com/QuantumNous/new-api/commit/2f085577c1ce238fc66c837964a69154418e0e8f) [PR 8805](https://github.com/QuantumNous/new-api/pull/8805) | fix | 纳入 | Claude 多段思考和明确终态下的 Chat 停止原因 |
| [9cf7a50d0](https://github.com/QuantumNous/new-api/commit/9cf7a50d0db5fb53acb5bd87df279ebe0ba239b5) [PR 8804](https://github.com/QuantumNous/new-api/pull/8804) | fix | 纳入 | 从缓冲事件恢复末帧缺失的正文及有效工具调用 |
| [dea1ad314](https://github.com/QuantumNous/new-api/commit/dea1ad3149ca7293d65166fe16627d4d20762059) [PR 8642](https://github.com/QuantumNous/new-api/pull/8642) | fix | 纳入 | 推理内容与回答正文分离 |
| [faad5a136](https://github.com/QuantumNous/new-api/commit/faad5a136a8d7a7dbc425486b8252326f62d52d2) [PR 8386](https://github.com/QuantumNous/new-api/pull/8386) | fix | 纳入 | Responses 流上游错误透传与结束处理 |
| [4ad62ad84](https://github.com/QuantumNous/new-api/commit/4ad62ad84f00b8cefd7634b31d5367b698616291) [PR 8803](https://github.com/QuantumNous/new-api/pull/8803) | fix | 纳入 | Chat 转 Messages 的流事件和工具历史 |
| [26f9a1c80](https://github.com/QuantumNous/new-api/commit/26f9a1c801bee66defd49d7085f7bb24003088f1) [PR 8802](https://github.com/QuantumNous/new-api/pull/8802) | chore | 适配 | 运行时依赖 moejs 和 moego 升级至 alpha.6，保留本地 Go 版本 |
| [370cdc909](https://github.com/QuantumNous/new-api/commit/370cdc90939cbd6b2e4d30fd525c33a4abb0cba5) | fix | 纳入 | Claude 流只发送一次 message_start |
| [cf85b18b4](https://github.com/QuantumNous/new-api/commit/cf85b18b46a8a1316c51649bc331fa8ec76d8700) [PR 8801](https://github.com/QuantumNous/new-api/pull/8801) | fix | 纳入 | 看板有界停机并取消未完成的写入 |
| [d59561fd6](https://github.com/QuantumNous/new-api/commit/d59561fd6c62ca09f014fd2ac44639be5fe28762) | fix | 适配 | 上游明确报告用量时按失败生成规则结算，复用本地钱包和日志 |
| [bd43861af](https://github.com/QuantumNous/new-api/commit/bd43861af9771240c5a09d288f9306a276a152d5) [PR 8751](https://github.com/QuantumNous/new-api/pull/8751) | feat | 功能 | 增加 OpenCode 渠道及控制台入口 |
| [3ed5604e3](https://github.com/QuantumNous/new-api/commit/3ed5604e31c6f1275f904b11a0fb4f4cf76a9024) [PR 8782](https://github.com/QuantumNous/new-api/pull/8782) | fix | 适配 | 分离失败批次，停机排空记账，保留本地提交成功后升组 |
| [11976406b](https://github.com/QuantumNous/new-api/commit/11976406b1851d6738819a501d01deb458555499) [PR 8784](https://github.com/QuantumNous/new-api/pull/8784) | fix | 适配 | 统一各支付商的报价与订单金额，保留购买单位和本地资金流 |
| [bce0802e6](https://github.com/QuantumNous/new-api/commit/bce0802e6b02de1c062065ae7a0284d184977898) [PR 8783](https://github.com/QuantumNous/new-api/pull/8783) | refactor | 纳入 | JSON 与 SSE 共用真实搜索次数统计 |
| [b373c5fee](https://github.com/QuantumNous/new-api/commit/b373c5feed4867f920b82c325d2a5cbe8bea603e) [PR 8774](https://github.com/QuantumNous/new-api/pull/8774) | fix | 纳入 | Imagen 与即梦按实际交付图片结算 |
| [97eef98d8](https://github.com/QuantumNous/new-api/commit/97eef98d8faba96203a11c0f8ac6be4bb1ac5c51) [PR 8511](https://github.com/QuantumNous/new-api/pull/8511) | fix | 纳入 | OpenAI Responses 优先使用 tool_usage 的搜索回执 |
| [e608ed091](https://github.com/QuantumNous/new-api/commit/e608ed091293e2a3871a91fafc05de06fe127527) [PR 8775](https://github.com/QuantumNous/new-api/pull/8775) | fix | 纳入 | Pancake 已付款回调查单临时失败时允许重试 |
| [eeed74f5f](https://github.com/QuantumNous/new-api/commit/eeed74f5f06ab150c11d6b69f034a904b857b692) | fix | 适配 | Compose 停机宽限时间设为三分钟，升级说明见本文 |
| [ba83a025c](https://github.com/QuantumNous/new-api/commit/ba83a025c253a3d213ff355591094857a140983d) [PR 8767](https://github.com/QuantumNous/new-api/pull/8767) | fix | 纳入 | Stripe Checkout 同步折扣及令牌数量 |
| [73d610e31](https://github.com/QuantumNous/new-api/commit/73d610e319117529c33c7f3c751cb878591183b3) [PR 8765](https://github.com/QuantumNous/new-api/pull/8765) | fix | 适配 | 订单与手工补单保留精确到账额度，兼容本地升组和准入 |
| [e45011db1](https://github.com/QuantumNous/new-api/commit/e45011db171a61ca6e83926cb47c88f86016d36f) [PR 7449](https://github.com/QuantumNous/new-api/pull/7449) | feat | 不移植 | 维护者已确认保留用户组与计价组分离，见[功能冲突](#功能冲突) |
| [159636f1d](https://github.com/QuantumNous/new-api/commit/159636f1da5191f1ee8e2fea1f051d1557097555) [PR 7311](https://github.com/QuantumNous/new-api/pull/7311) | fix | 纳入 | Google Veo 使用 sampleCount |
| [1e4ca0b24](https://github.com/QuantumNous/new-api/commit/1e4ca0b24e2972a2c53047923d12b58dcc2c0563) [PR 6767](https://github.com/QuantumNous/new-api/pull/6767) | test | 纳入 | 过期认证流程测试以实际清理保留期构造夹具 |
| [7a6baa0cb](https://github.com/QuantumNous/new-api/commit/7a6baa0cba5becf8c76ab0352ee3ade0086570d0) [PR 8768](https://github.com/QuantumNous/new-api/pull/8768) | fix | 纳入 | 用户抽屉内订阅表不再被压缩 |
| [96fbc6bb1](https://github.com/QuantumNous/new-api/commit/96fbc6bb1aac76bfc5677e59088afd33668bdbf8) | feat | 功能 | 插件共用模型匹配，允许请求插件范围使用 re: 正则 |
| [9e6e9e77e](https://github.com/QuantumNous/new-api/commit/9e6e9e77ea40a2e61a12aab0e96ebd460d3a73cc) [PR 8727](https://github.com/QuantumNous/new-api/pull/8727) | feat | 功能 | Claude Opus 和 Sonnet 5.6 思考能力 |
| [ad1988f70](https://github.com/QuantumNous/new-api/commit/ad1988f70283bc7893d3d69147a789177ac8a55a) [PR 8766](https://github.com/QuantumNous/new-api/pull/8766) | fix | 纳入 | Stripe 补单可重试且不重复入账 |
| [8f7a9d3f3](https://github.com/QuantumNous/new-api/commit/8f7a9d3f3ad32af906f6359849ffb1b58926e509) [PR 7658](https://github.com/QuantumNous/new-api/pull/7658) | fix | 纳入 | 停机前排空待提交的批量更新 |
| [8ee27c64a](https://github.com/QuantumNous/new-api/commit/8ee27c64a8dcabe08f591b20249bdb7ad4874130) | feat | 功能 | 内联媒体标准化并按插件实例控制 Base64 读取 |
| [850ada42c](https://github.com/QuantumNous/new-api/commit/850ada42c0aca2285a00153a76ee152a87c2affc) [PR 8761](https://github.com/QuantumNous/new-api/pull/8761) | fix | 纳入 | Redis 旧余额不能单独决定钱包预扣成功 |
| [48b80d5d8](https://github.com/QuantumNous/new-api/commit/48b80d5d8f5b2e35078aeed47ab73275863b48d0) | fix | 纳入 | Gemini 非透传请求归一内联 Base64 |
| [cfa2d8fc3](https://github.com/QuantumNous/new-api/commit/cfa2d8fc33430fc14babd5072d5d2e871ace283c) [PR 8513](https://github.com/QuantumNous/new-api/pull/8513) | fix | 纳入 | 统一入账计算，Creem 旧额度不重复放大 |
| [eacc5ef50](https://github.com/QuantumNous/new-api/commit/eacc5ef508b531382dd467b252e5d58c45b81007) [PR 8760](https://github.com/QuantumNous/new-api/pull/8760) | fix | 适配 | 音频按次使用已配置价格 |
| [fe1d2e19c](https://github.com/QuantumNous/new-api/commit/fe1d2e19c1148e2d03d8e1f8855935895a770b56) [PR 8759](https://github.com/QuantumNous/new-api/pull/8759) | fix | 纳入 | Gemini 图片在客户端断连时保留预留量 |
| [69b6fd004](https://github.com/QuantumNous/new-api/commit/69b6fd004ef6e0c797f743c9f1bd46fd31763fa1) [PR 8735](https://github.com/QuantumNous/new-api/pull/8735) | fix | 纳入 | 按管理权限返回渠道配置，短凭据也遮蔽 |
| [81ccb574d](https://github.com/QuantumNous/new-api/commit/81ccb574d0a4b2f2402e8a901564a855d1328d0d) [PR 8736](https://github.com/QuantumNous/new-api/pull/8736) | fix | 纳入 | Gemini 原生接口按成品图数结算 |
| [7ff301fbe](https://github.com/QuantumNous/new-api/commit/7ff301fbe98042020ad0b8b62dee51c45b5eed38) [PR 8734](https://github.com/QuantumNous/new-api/pull/8734) | fix | 纳入 | 绑定和登录共用一次性 TOTP 验证 |
| [e1f6cc414](https://github.com/QuantumNous/new-api/commit/e1f6cc414f2c70d138d646f9028116e491ada1d9) [PR 8675](https://github.com/QuantumNous/new-api/pull/8675) | fix | 纳入 | 重建渠道缓存时补齐缺失的组映射 |
| [ecb04deef](https://github.com/QuantumNous/new-api/commit/ecb04deef2f03522ab460b5032e616d54710f916) [PR 8733](https://github.com/QuantumNous/new-api/pull/8733) | fix | 适配 | 钱包或订阅与令牌按同一事务结算 |
| [0fb8bc033](https://github.com/QuantumNous/new-api/commit/0fb8bc0336a1b4cf98d40c590344d311e7daffd1) [PR 8732](https://github.com/QuantumNous/new-api/pull/8732) | fix | 纳入 | Linux amd64 无 AVX 兼容构建及 Westmere 启动检查 |
| [caedc72f9](https://github.com/QuantumNous/new-api/commit/caedc72f93b9e2f1fd711b211d8c9215d8ad519d) [PR 8713](https://github.com/QuantumNous/new-api/pull/8713) | fix | 适配 | 订阅退款原子化，避免重复退款和 SQLite 写锁超时 |
| [820c4e6bc](https://github.com/QuantumNous/new-api/commit/820c4e6bca6cf0418627a114f1bf3b268f71d1b0) | ci | 跳过 | 上游插件市场与发布流程的同步门禁 |
| [74c0c729f](https://github.com/QuantumNous/new-api/commit/74c0c729fb9bd1998ea554d4f953ade3fac6b363) | chore | 纳入 | Vidu 1.2.1 及水印处理回归 |
| [a301bc17d](https://github.com/QuantumNous/new-api/commit/a301bc17decaecce6a2277b7c9a2f793849d5ee0) | feat | 功能 | 阿里转写及按字段配置时长上限 |
| [712452ffe](https://github.com/QuantumNous/new-api/commit/712452ffe007248016bf678228210b73af3f1204) | fix | 纳入 | 兼容 RFC 4648 编码变体，无效媒体请求返回 400 |
| [bd900c868](https://github.com/QuantumNous/new-api/commit/bd900c868ca578dbb1316288233fa86cacea929d) [PR 8689](https://github.com/QuantumNous/new-api/pull/8689) | feat | 功能 | Gemini Helium 思考等级 |
| [014325359](https://github.com/QuantumNous/new-api/commit/0143253591179419b6a1a374ee8e350018dd6c66) | feat | 功能 | 插件并发、挂起请求和空闲池参数可配 |
| [dcd91be65](https://github.com/QuantumNous/new-api/commit/dcd91be658dfee3f6c933155c9cd56b668698b58) | fix | 纳入 | Chat 转 Responses 接受扁平自定义工具及 tool_choice |
| [f45ab1c2d](https://github.com/QuantumNous/new-api/commit/f45ab1c2d5ffbf3f7a8ef732a5287767eabef2c2) [PR 8434](https://github.com/QuantumNous/new-api/pull/8434) | feat | 功能 | 任务路由可收集未匹配项并传递错误 |
| [1ed507031](https://github.com/QuantumNous/new-api/commit/1ed5070315b912e9902e66b4725cefac08ec6dbc) [PR 8622](https://github.com/QuantumNous/new-api/pull/8622) | fix | 纳入 | 豆包单参考图与阿里百炼图片模型映射 |

## 问题汇总

主清单 279 条。除 256 条开放问题和 23 条近期关闭问题外，从更早关闭的 1685 条 bug 索引及相关报告中追溯 51 条。历史明细里有 42 条来自主清单正文引用，另有 9 条同类、前序或重复报告。历史项中有 44 条仍带 bug 标签，7 条没有该标签，后者标为“补充”。未将所有早期关闭项列为已审。按问题编号去重，同一缺陷可能有多份报告。

“修复”表示本轮在 fork 中处理了确认适用的代码路径，“上游修复”表示本次移入的上游改动覆盖了该问题，“已有处理”表示基线中已存在相应处理。以上按问题归类，不能相加当作独立缺陷数。“按决策实现”单列本轮确认的 16 个业务改动，不重复计入“修复”。“缓解”和“部分解决”保留未验证的场景。证据不足或未复现的报告没有据此更改业务规则。上游开放、关闭状态与本地判断分别记录，未在 GitHub 操作这些 issue。

| 结论 | 开放 | 近期关闭 | 历史 | 合计 |
| --- | ---: | ---: | ---: | ---: |
| 修复 | 139 | 3 | 1 | 143 |
| 上游修复 | 8 | 11 | 6 | 25 |
| 已有处理 | 43 | 5 | 29 | 77 |
| 缓解 | 11 | 2 | 5 | 18 |
| 部分解决 | 1 | 0 | 0 | 1 |
| 按决策实现 | 16 | 0 | 0 | 16 |
| 保留现状 | 0 | 0 | 1 | 1 |
| 配置或预期 | 15 | 0 | 3 | 18 |
| 证据不足 | 9 | 2 | 4 | 15 |
| 未复现 | 13 | 0 | 1 | 14 |
| 外部 | 1 | 0 | 1 | 2 |
| 总计 | 256 | 23 | 51 | 330 |

## 协议转换回归

[#8092](https://github.com/QuantumNous/new-api/issues/8092) 按原编号列示，计为一条 issue。结果来自本地协议样例和模拟 HTTP 响应，未连接真实模型。另用 `TestResponsesStreamMessageIdentity` 验证仅带消息 ID、稀疏序号、交错消息及快照去重。

| 项 | 方向 | 验证结果 | 回归用例 |
| ---: | --- | --- | --- |
| 1 | Chat → Responses | 保留 top_logprobs，分别验证未传、0、3。 | [TestOpenAILogprobRequests](relaykit/relayconvert/request_registry_test.go) |
| 2 | Chat → Responses | input_image 保留合法的 detail，缺失时回退 auto。 | [TestChatCompletionsRequestToResponsesRequestImageDetail](relaykit/relayconvert/internal/oai_chat/to_oai_responses_req_test.go) |
| 3 | Chat → Responses | 拒绝内容写入 refusal 项与分段 refusal.delta。 | [TestChatResponsesStreamRefusalAndLogprobs](relay/channel/openai/chat_via_responses_test.go) |
| 4 | Chat → Responses | 正文项、增量和结束事件保留概率列表。 | [TestChatResponsesRefusalAndLogprobsRoundTrip](relay/channel/openai/chat_via_responses_test.go) |
| 5 | 图片编辑 JSON → SSE | 完成事件及 type 同为 image_edit.completed。 | [TestOpenaiImageEditJSONStreamPreservesMetadataAndZeroUsage](relay/channel/openai/image_stream_test.go) |
| 6 | 图片 JSON → SSE | 保留 size、quality、background 和 output_format。 | [TestOpenaiImageEditJSONStreamPreservesMetadataAndZeroUsage](relay/channel/openai/image_stream_test.go) |
| 7 | 图片 JSON → SSE | 全零 usage 保留三个显式计数。 | [TestOpenaiImageEditJSONStreamPreservesMetadataAndZeroUsage](relay/channel/openai/image_stream_test.go) |
| 8 | Responses → Chat | top_logprobs 或概率 include 可启用 logprobs，单独 include 不虚构非零数量。 | [TestOpenAILogprobRequests](relaykit/relayconvert/request_registry_test.go) |
| 9 | Responses → Chat | 内联图片和远程地址均包装为 image_url 对象，保留 URL 及 high。 | [TestOpenAIMarkedImageRoundTrip](relaykit/relayconvert/request_registry_test.go) |
| 10 | Responses → Chat | 拒绝与正文分别输出，纯拒绝和仅有完成事件的流也保留拒绝原因。 | [TestResponsesToChatSparseStreamContent](relay/channel/openai/chat_via_responses_test.go) |
| 11 | Responses → Chat | 概率进入 choice.logprobs.content，末帧补发只输出未交付部分。 | [TestResponsesStreamMessageSnapshots](relaykit/relayconvert/internal/oai_responses/to_oai_chat_resp_test.go) |
| 12 | Chat → Responses | PDF 的 filename 和 file_data 位于 input_file 同层。 | [TestOpenAIFileAndChatMediaConversions](relaykit/relayconvert/request_registry_test.go) |
| 13 | Gemini → Chat | 同一 model 回合保留文字和 functionCall，纯工具场景不插入文字。 | [TestGeminiToOpenAIChatPreservesTextAlongsideToolCalls](relaykit/relayconvert/request_registry_test.go) |
| 14 | Claude → Chat | 含 tool_use 的 assistant 消息保留原文。 | [TestClaudeMessagesToOpenAIChatPreservesAssistantTextWithToolCalls](relaykit/relayconvert/request_registry_test.go) |
| 15 | Claude → Chat | URL 来源图片保留原地址。 | [TestOpenAIFileAndChatMediaConversions](relaykit/relayconvert/request_registry_test.go) |
| 16 | Gemini SSE → Chat | 同帧 thought 进入 reasoning_content，答案进入 content。 | [TestGeminiChatMixedThoughtAndText](relaykit/relayconvert/internal/gemini_chat/to_oai_chat_resp_test.go) |
| 17 | Gemini → Chat | 按候选分别给出 tool_calls 和 stop。 | [TestGeminiChatMixedThoughtAndText](relaykit/relayconvert/internal/gemini_chat/to_oai_chat_resp_test.go) |
| 18 | Gemini → Chat | 完整保留只有一个换行的候选，以及正文末尾换行。 | [TestGeminiToChatKeepsCandidateTextIndependent](relaykit/relayconvert/internal/gemini_chat/to_oai_chat_resp_test.go) |
| 19 | Gemini → Chat | JSON MIME 映射为 json_object，提供 schema 时映射为 json_schema。 | [TestGeminiGenerationConfigToChat](relaykit/relayconvert/request_registry_test.go) |
| 20 | Claude → Chat | 纯文本文档保留正文，后续提问不丢失。 | [TestOpenAIFileAndChatMediaConversions](relaykit/relayconvert/request_registry_test.go) |
| 21 | Gemini → Chat | 内联 WAV 音频转 input_audio，保留格式及载荷。 | [TestOpenAIFileAndChatMediaConversions](relaykit/relayconvert/request_registry_test.go) |
| 22 | Gemini → Chat | 保留概率开关及数量，包括 false 与 0。 | [TestGeminiGenerationConfigToChat](relaykit/relayconvert/request_registry_test.go) |
| 23 | Gemini → Chat | 保留 seed、presence_penalty 和 frequency_penalty，拒绝无法无损表达的种子。 | [TestGeminiGenerationConfigToChat](relaykit/relayconvert/request_registry_test.go) |
| 24 | Chat SSE → Claude | 同帧按顺序发出思考、正文、工具，工具参数可以跨帧。 | [TestClaudeStreamingMixedToolCalls](relaykit/relayconvert/internal/oai_chat/to_claude_messages_resp_test.go) |
| 25 | Chat → Responses | logprobs=true 转为 include 中的 message.output_text.logprobs。 | [TestOpenAILogprobRequests](relaykit/relayconvert/request_registry_test.go) |

上游最近三项修复另作回归，不计入 #8092 的 25 项。

- [TestAdvancedCustomVideoRouteReportsOpenAIVideoEndpoint](relaykit/dto/channel_settings_test.go) 验证自定义视频端点，保留按模型筛选的行为。
- [TestHandleStreamFormatPreservesToolCallDeltas](relay/channel/openai/stream_first_response_test.go) 验证工具参数增量不补入 `type: null`，原有类型仍保留。
- [TestConvertResponsePreservesClaudeToolInputNumbers](relaykit/relayconvert/response_registry_test.go) 覆盖工具参数中的大整数和高精度数字。[TestUnmarshalUseNumberRequiresOneDocument](relaykit/relayconvert/kitutil/json_test.go) 检查单个 JSON 文档边界。

## 开放问题

| Issue | 主题 | 本地结论 | 核对依据与边界 |
| --- | --- | --- | --- |
| [#8886](https://github.com/QuantumNous/new-api/issues/8886) | 密钥页面出现 500 错误 | 缓解 | 报告只有 /keys 通用错误截图，缺少请求和堆栈。已复现并处理异常时间、畸形地址缓存和接口失败，列表、搜索、编辑可原地重试。浏览器和三库回归见验证记录，尚不能确认报告者遇到的是同一原因。 |
| [#8848](https://github.com/QuantumNous/new-api/issues/8848) | 登出功能不可用 | 未复现 | controller/auth_session_test.go 实测同源、匹配令牌与 Cookie 登出和重复登出均成功，另一会话保持有效。异源 403、会话错配 409。代理场景需核对 Origin 与可信来源。 |
| [#8649](https://github.com/QuantumNous/new-api/issues/8649) | Improve contrast, accessibility, a11y | 修复 | 共享 Checkbox 与 Switch 使用前景色提高未选中的边框及轨道对比，保留尺寸、焦点环和禁用状态。价格编辑器现使用 Switch，已同时覆盖。 |
| [#8641](https://github.com/QuantumNous/new-api/issues/8641) | v1/models返回的模型数据不兼容codex cli! | 修复 | ListModels 对含 client_version 或 Codex UA 的请求附加 models，保留 OpenAI data。按 openai/codex rust-v0.177.4 的 ModelInfo 必需字段和公开目录的截断策略构造，沿用令牌、分组和计价过滤。未连接真实 CLI。 |
| [#8521](https://github.com/QuantumNous/new-api/issues/8521) | Channel model_mapping does not map tools&#91;&#93;.model (Anthropic advisor tool, Responses image_generation) | 修复 | relay/helper/model_mapped.go 将同一链式映射应用于 Claude advisor 与 Responses image_generation 工具，保持函数参数顺序、主模型与透传策略。测试含自映射和循环。 |
| [#8500](https://github.com/QuantumNous/new-api/issues/8500) | minimax: audio/speech 请求忽略渠道「模型映射」，上游收到的是原始模型名 | 修复 | relay/channel/minimax/adaptor.go 在合并音频元数据后使用已映射模型。TestSpeechUsesMappedModelAfterMetadata 覆盖别名。 |
| [#8379](https://github.com/QuantumNous/new-api/issues/8379) | 模型类型不正确，调用示例 显示不正确，视频生成的模型显示的是对话的示例 | 修复 | model/pricing.go 按模型和插件协议生成端点，模型详情新增视频示例。TestPricingTaskProtocolScopedByModel 区分视频、图片及独立模型。 |
| [#8368](https://github.com/QuantumNous/new-api/issues/8368) | 预扣费不计输出 token，低余额账号可通过并发请求大幅透支钱包 | 修复 | 非免预扣钱包为 Chat、Claude、Gemini 和 Responses 明示的输出上限预留增量费用，按冻结表达式或旧倍率和生效分组计算。预扣倍率仍只影响输入，按实际用量退差。没有声明上限、免预扣、订阅和额外工具费不构成硬限额。 |
| [#8238](https://github.com/QuantumNous/new-api/issues/8238) | 编辑用户时分组框只列出 GroupRatio 中的分组，无法设置只在分组规则中定义的用户分组 | 已有处理 | 本地用户抽屉与列表调用 getAdminUserGroups，读取独立的用户组配置。沿用本地用户组与计价组分离语义。 |
| [#8226](https://github.com/QuantumNous/new-api/issues/8226) | Stripe支付EventTypeCheckoutSessionAsyncPaymentFailed处理不完整 | 修复 | Stripe 延迟失败事件先关闭待支付订阅，再按未找到回退充值订单，数据库异常返回 503 供重试。TestStripePaidWebhookRetries 覆盖重复、支付成功后乱序、渠道不符和存储失败。 |
| [#8217](https://github.com/QuantumNous/new-api/issues/8217) | 额度展示类型设为 CNY 后，/api/status 仍返回 quota_display_type: "USD"，前台价格币种不跟随配置 | 修复 | LoadOptionsFromDatabase 优先显式 general_setting.quota_display_type，同步旧布尔开关。TestStatusHonorsStoredDisplayTypeBeforeLegacySwitch 核对 CNY、CUSTOM、TOKENS 和两种旧值的 /api/status。 |
| [#8210](https://github.com/QuantumNous/new-api/issues/8210) | API密钥创建输入存在问题 | 修复 | 后端自动分组接口同时返回剩余可创建数量。批量创建前验证正整数与剩余名额，避免截断和超额部分创建，逐次创建仍执行后端限制。 |
| [#8203](https://github.com/QuantumNous/new-api/issues/8203) | memoryStorage.Close 后仍保留请求体缓冲区引用 | 修复 | common 的 memoryStorage.Close 释放 data 和 reader 引用，已借出的独立游标仍可读，重复关闭不重复扣减。 |
| [#8196](https://github.com/QuantumNous/new-api/issues/8196) | WebSocket 消费日志的“首字时间”记录了非正文事件到达时间 | 上游修复 | 75c398569 WebSocket 首字计时排除限流、状态等元数据帧。 |
| [#8170](https://github.com/QuantumNous/new-api/issues/8170) | Claude Messages 请求含 search_result 块时转换为 OpenAI Chat 失败（500），放在 tool_result 中时内容被替换为 "null" | 修复 | ClaudeMessageSource 支持字符串来源，检索结果不当作文件下载。TestClaudeSearchResultsToChat 验证 user 与 tool_result 的来源、标题、正文、计数和 Chat、Responses 转换。 |
| [#8168](https://github.com/QuantumNous/new-api/issues/8168) | Ollama 渠道 chat completions 的 cache_tokens 恒为 0（原生 /api/chat 未解析 prompt_eval_cached_count） | 修复 | relay/channel/ollama/stream.go 在两种响应中读取 prompt_eval_cached_count，忽略负数和超过输入的值，不重复加到总量。 |
| [#8156](https://github.com/QuantumNous/new-api/issues/8156) | 模型广场页面中模型的调用示例出现代码高亮失效和缩进错误 | 修复 | web/src/features/pricing 的示例修正 JSON 缩进、字符串与 URL、Shell 引号、自定义 Anthropic 请求头和方法。model-cards.test.tsx 验证四种语言、Gemini contents、Jina documents、主题高亮与复制内容。已使用 NEW_API_KEY 单句提示。 |
| [#8150](https://github.com/QuantumNous/new-api/issues/8150) | 订阅套餐月度额度强制按自然月重置，导致月末购买的用户短时间内重复获得整月额度 | 修复 | 新增可选 billing_month，按生效日和时刻逐月重置。小月取月末，下月恢复原日，到期点不再发放。原 monthly 保留自然月行为，界面明确标成每月 1 日。 |
| [#8149](https://github.com/QuantumNous/new-api/issues/8149) | Claude 入口的上游 HTTP 错误响应将 code 误作 error.type | 修复 | relaykit/types/error.go 保留上游错误类型，缺失时回退至可用的字符串错误码或 upstream_error，保留地址脱敏。 |
| [#8140](https://github.com/QuantumNous/new-api/issues/8140) | 非流式 relay：客户端断开后上游请求不被取消；上游发出响应头后停住时请求既不报错也不结束 | 修复 | DoApiRequest、DoFormRequest 继承客户端取消。新增 RELAY_RESPONSE_BODY_TIMEOUT，单次非 SSE 读取默认 1800 秒，0 关闭。取消后停止重试。真实本地 HTTP 服务和阻塞管道均验证退出。 |
| [#8108](https://github.com/QuantumNous/new-api/issues/8108) | Playground页面发送对话，非流式响应，当上游返回 401 后自动跳转到概览页 | 修复 | Playground 对供应商 401 只报告当前调用失败，仍允许带 AUTH_ 业务码的平台会话错误进入正常刷新。server-error-notifications 回归通过。 |
| [#8092](https://github.com/QuantumNous/new-api/issues/8092) | 代码检查反馈：发现 25 处潜在问题，供项目维护者参考 | 修复 | 见本文 25 项协议转换回归表，含公开接口、流式输出、缓冲恢复和独立模块。 |
| [#8085](https://github.com/QuantumNous/new-api/issues/8085) | &#91;Bug / 需求&#93; 订阅套餐的价格展示币种无法自定义，前台硬编码为 $ 导致与 CNY 额度冲突 | 修复 | 套餐卡片、订单确认、管理列表和绑定页统一显示渠道原价，移除强制美元符号，单列余额所需额度。支付币种由各网关决定，未改历史金额和入账基准。 |
| [#8084](https://github.com/QuantumNous/new-api/issues/8084) | Gemini: input tokens bill as zero when upstream reports promptTokenCount=0 with a non-zero totalTokenCount | 修复 | GeminiUsageMetadata.InputTokens 在上游 prompt 为零且提供候选输出时，按总数减候选和思考还原输入。工具输入不重复累加，总数不足不倒扣。 |
| [#8066](https://github.com/QuantumNous/new-api/issues/8066) | v1.0.0-rc.46 API密钥 过期时间失效 | 修复 | ValidateUserToken 到达截止秒即拒绝，数据库和 Redis 缓存读取分别验证。已建立长连接的持续中断不在此次新请求检查内。 |
| [#8049](https://github.com/QuantumNous/new-api/issues/8049) | Chat→Claude 请求转换给仅含 tool_use 的 assistant 回合注入 "..." 文本块 | 修复 | relaykit 的 Chat → Claude 转换不再给纯工具调用注入省略号，保留原有文本，更新对应 golden。 |
| [#8034](https://github.com/QuantumNous/new-api/issues/8034) | 分组定价页保存静默失败：AutoGroups 值为 &lt;nil&gt; 时表单永久 invalid，onInvalid 只处理 MaxTokenAutoGroups | 修复 | model/option.go 加载旧 &lt;nil&gt;、null 和空串时归一为空数组，保存前校验字符串数组，错误不清空生效配置。分组表单可修复旧值，并切到错误字段显示具体原因。 |
| [#8014](https://github.com/QuantumNous/new-api/issues/8014) | 即梦图片响应未按实际 URL/base64 载荷数更新计费数量 | 上游修复 | b373c5fee 即梦按实际有效图片结算，同一产物的 URL 与 base64 只算一次。 |
| [#8013](https://github.com/QuantumNous/new-api/issues/8013) | Imagen 响应产物数与请求数不同时，按张计费数量仍沿用请求 n | 上游修复 | b373c5fee Imagen 按有效成品结算，过滤项不算交付图片。 |
| [#7999](https://github.com/QuantumNous/new-api/issues/7999) | 通过 POST /v1/video/generations 提交的任务不执行用量表达式差额结算（platform 退化为渠道类型数字，无 tiered_snapshot） | 已有处理 | TestLegacyVideoSubmissionResolvesDoubaoUsageExpression 用旧入口、实际豆包插件与本地 HTTP 回执验证。数字 platform 仍可解析到插件，提交有快照，48437 tokens 重算 1695295 额度。 |
| [#7957](https://github.com/QuantumNous/new-api/issues/7957) | OpenAI Chat stream with metadata-only EOF is recorded as success and never retried | 修复 | 仅角色帧后裸 EOF，未写响应且没有已报用量时可重试。已报输入时仅开启 NoChargeEmptyFailure 可重试，否则记录失败并保留结算，防止重复花费。 |
| [#7948](https://github.com/QuantumNous/new-api/issues/7948) | BUG：偶发出现PGsql连接失败的问题 | 已有处理 | model/channel_cache_missing_group_test.go 覆盖加载失败保留旧缓存。外部 PostgreSQL 短暂不可达没有本地复现证据。 |
| [#7943](https://github.com/QuantumNous/new-api/issues/7943) | 找不到模型 | 证据不足 | 记录显示已选择渠道，HTTP 400 来自上游。需要该渠道实际可接受的模型名和映射，不能由单个响应推断本地丢模型。 |
| [#7939](https://github.com/QuantumNous/new-api/issues/7939) | Amazon Bedrock OpenAI model IDs (global./us./openai. prefix) are not recognized, so max_tokens is not convert… | 修复 | 在 GetOpenAIChatCapabilities 识别 Bedrock 的 global.openai.、us.openai. 和 openai. 等前缀，保留实际模型 ID 与未知命名空间。 |
| [#7913](https://github.com/QuantumNous/new-api/issues/7913) | 模型映射不成功 | 证据不足 | ModelMappedHelper 可处理多跳、渠道测试及跨协议模型映射。原报告仅含截图和 404，未给转发模式、上游根地址和实际报文。 |
| [#7905](https://github.com/QuantumNous/new-api/issues/7905) | Realtime usage 不解析复数 input_tokens_details / output_tokens_details，分项计费为 0 | 修复 | relaykit/dto/realtime.go 兼容单数、复数明细字段。两者共存时按输入和输出分别优先原字段，显式零不被覆盖。 |
| [#7904](https://github.com/QuantumNous/new-api/issues/7904) | realtime 会话逐段实扣后结束时再结算一次，钱包预扣被覆盖 | 上游修复 | service/quota.go 记录已经实扣的 RealtimeChargedQuota，断开只结剩余差额。TestRealtimeSettlement 和 TestRealtimePerRequestSettlement 验证两种模式。 |
| [#7894](https://github.com/QuantumNous/new-api/issues/7894) | deepseek-flash 第三方渠道接入的claude code 或dsh 编程 思考会出现中断stream ended before message stop | 已有处理 | TestOaiStreamHandlerClaudeFinalizesOnlyCleanOutput 和 ClaudeUsageBetweenDeltas 覆盖有内容且正常终止时只发一次 block_stop、message_delta、message_stop。非正常截断不伪装完成，缺少报告渠道的原始 SSE。 |
| [#7892](https://github.com/QuantumNous/new-api/issues/7892) | 关于阿里 moude router wan3.0-video 接入newapi 使用配置报错 | 配置或预期 | 阿里插件声明 wan3.0-video 与 prime，使用 DashScope 任务协议。报告的 qwen/ 前缀和 X-MR-Async 属于另一个 Model Router 接口，不能按同一轮询协议处理。 |
| [#7866](https://github.com/QuantumNous/new-api/issues/7866) | 模型管理中有部分模型无法删除，且实际不存在于任何渠道 | 未复现 | SearchModelsWithChannels 仅合并 models 与渠道 models 列，包括停用渠道，不靠遗留 abilities。合成行无元数据 ID。TestModelDeletionDatabaseMatrix 验证删除元数据与选择性移除渠道模型、清价和回滚，未批量清理用户数据。 |
| [#7827](https://github.com/QuantumNous/new-api/issues/7827) | clickhouse:sql: Scan error on column index 18, name "other": unsupported audit metadata database type &#42;chcol.… | 已有处理 | model/audit_log.go 在 ClickHouse 读取时设置 output_format_native_write_json_as_string，并关闭 64 位整数引号，写入预编码 JSON。本轮未连接 ClickHouse。 |
| [#7804](https://github.com/QuantumNous/new-api/issues/7804) | OpenAI 兼容渠道 /v1/responses 多轮转发：input reasoning 项 content 字段被上游以 input.reasoning 非法拒收 | 按决策实现 | 维护者选择 C 并保留 B。直连目标同样返回 400。网关对明确的摘要格式错误转换后重试一次，支持按渠道提前转换，见[第 10 条](#业务规则评审)。 |
| [#7777](https://github.com/QuantumNous/new-api/issues/7777) | Claude 流式缓存写入：message_delta 合成 {ephemeral_5m: 总量}，5m/1h 逐字段合并导致重复计费（main 可复现，附测试） | 修复 | message_delta 的累计 cache_creation 对象整体替换，不再沿用旧档。只有总量时不补造 5m 档。测试同时核对转发明细和最终记账。 |
| [#7751](https://github.com/QuantumNous/new-api/issues/7751) | 首字时间大于耗时总时长 | 修复 | service/log_info_generate.go 使用同一时钟记录 use_time_ms 和 frt，保留原 use_time 整数列。桌面、移动、详情、导出共用 logDurationSeconds，旧数据用首字作下界。前端 32 项通过。 |
| [#7735](https://github.com/QuantumNous/new-api/issues/7735) | 开两步验证或者涉及改密码等出现疑似无法验证的bug | 未复现 | controller/security_enrollment_test.go 覆盖密码二次验证、操作和会话绑定、过期及重放。缺少站点具体错误码和代理情况。 |
| [#7719](https://github.com/QuantumNous/new-api/issues/7719) | 调用生图模型接口报错 | 配置或预期 | plugins/tasks/alibaba/plugin.js 将 qwen-image-3.0 分配给百炼渠道 17 的图片路由。需要同组已启用、对应模型的插件渠道，避免错误退回普通聊天渠道。 |
| [#7676](https://github.com/QuantumNous/new-api/issues/7676) | v1.0.0-rc.41：POST /v1/videos/{video_id}/remix 返回 500，触发 nil pointer panic | 修复 | ResolveOriginTask 按用户查原任务并初始化原渠道，remix 传递 GetUpstreamTaskID()，旧数据回退公开 ID。回归覆盖跨用户拒绝。 |
| [#7672](https://github.com/QuantumNous/new-api/issues/7672) | model list: &#96;owned_by&#96; shows &#96;advanced_custom&#96; instead of name for multiple advanced_custom channels. | 按决策实现 | 维护者选择 C。[模型列表](controller/model.go) 优先显示已配置的对外供应商名称，未配置时沿用原渠道类型回退，不公开内部渠道名称，见[第 15 条](#业务规则评审)。 |
| [#7666](https://github.com/QuantumNous/new-api/issues/7666) | 分流图将 token_id=0 的渠道测试流量显示为 "Unknown Token" | 修复 | quota_data.token_source 将渠道测试和操练场分开聚合，管理员不新增令牌维度。以往无来源快照的零 ID 行只显示未使用 API 令牌，正 ID 删除令牌沿用原标注。 |
| [#7640](https://github.com/QuantumNous/new-api/issues/7640) | &#91;求助，也可能是功能请求&#93;希望可以实现每一个渠道都遵循&#96;自动重试&#96;规则 | 按决策实现 | 维护者选择 B。模型设置默认调度策略，允许按计价组覆盖，统一配置重试、缓存亲和与渠道亲和，见[第 6 条](#业务规则评审)。未绑定策略的模型继续沿用原有重试设置。 |
| [#7632](https://github.com/QuantumNous/new-api/issues/7632) | StreamScannerHandler 中 end_reason 存在竞态，导致 scanner_error 被 client_gone 覆盖 | 未复现 | scanner 在清理触发 Close 后忽略派生的读取错误，优先记真实断开。已有生命周期测试区分上游读错、取消、关闭产生 EOF，不能把所有 body closed 视为上游故障。 |
| [#7593](https://github.com/QuantumNous/new-api/issues/7593) | Anthropic /v1/messages tools 字段未转换为 OpenAI 格式，上游报 400 field Tools&#91;0&#93;.Type invalid | 已有处理 | claude_messages/to_oai_chat_req.go 将工具逐项生成 type=function 和 function.parameters，并从 input_schema 读取参数。保留原文的请求透传模式不转协议。 |
| [#7591](https://github.com/QuantumNous/new-api/issues/7591) | 多密钥渠道经任务插件提交时，消费日志缺少 key 序号（multi_key_index） | 修复 | service/task_billing.go 复用 AppendRelayLogAdminInfo，异步提交与同步图片任务都只在 admin_info 暴露多密钥序号。 |
| [#7564](https://github.com/QuantumNous/new-api/issues/7564) | OpenAI developer messages are merged into Gemini systemInstruction with no notice | 修复 | Gemini 转换按原顺序分别保留指令并报告 developer_role_mapped，严格模式拒绝有损转换。 |
| [#7556](https://github.com/QuantumNous/new-api/issues/7556) | jev 任务插件创建的渠道，在模型广场的端点类型仍为 openai | 修复 | model/pricing.go 按模型和插件协议生成端点，模型详情新增视频示例。TestPricingTaskProtocolScopedByModel 区分视频、图片及独立模型。 |
| [#7551](https://github.com/QuantumNous/new-api/issues/7551) | Claude 上游在输出前 refusal（content 为空、output_tokens 0）时仍按 input_tokens 扣费，Anthropic 对此不计费 | 按决策实现 | 维护者选择 D，按渠道配置。[结算](service/billing.go) 将拒答计费和空生成免扣分开，管理员日志显示减免金额。2026-12-30 核对 [Anthropic 计费说明](https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback/pricing)，原例为输出前拒绝，类别为 `cyber`，官方免收。部分其他类别即使没有输出也收费。已输出后拒绝仍按输入及已输出计费。不能仅凭输出为零或回执有输入量判定。 |
| [#7549](https://github.com/QuantumNous/new-api/issues/7549) | Claude Messages 缺少 server_tool_use.id 时 Responses 转换 panic 且失败流仍计费 | 上游修复 | ClaudeResponsesStreamHandler 区分真实错误、写失败和未交付内容，失败后不重试已开始的流。TestClaudeStreamErrorRetriesOnlyBeforeTheClientGotEvents 覆盖无 ID、无输出返错和无 panic。 |
| [#7540](https://github.com/QuantumNous/new-api/issues/7540) | 流式图片请求在 Token 统计阶段重复下载已知类型图片，导致内网 URL 被 SSRF 拦截并返回 500 | 修复 | 文件类型已知时跳过重复探测下载，需要尺寸的图片继续通过受控文件服务读取。 |
| [#7506](https://github.com/QuantumNous/new-api/issues/7506) | v1.0.0-rc.39 动态加载供应商图标失败，多个页面仅显示首字母 | 未复现 | web/src/lib/lobe-icon.tsx 已覆盖 Windows 分隔符，当前 9 条图标用例通过。隔离环境曾因依赖链接导致动态导入失败，修正安装后通过。 |
| [#7489](https://github.com/QuantumNous/new-api/issues/7489) | fix(relay): terminal stream chunk with finish_reason is dropped when client does not request usage | 修复 | 原始用量仍用于结算。客户端关闭 usage 时仅删除该字段或跳过纯统计帧，保留同帧 finish_reason、工具和供应商扩展，末帧只发一次。 |
| [#7470](https://github.com/QuantumNous/new-api/issues/7470) | vLLM upstream returns "choices" as null, causing "cannot unmarshal" error in stream parsing | 未复现 | 原文标题为 null，报错却是 object。实测 choices:null 和用量尾帧解析通过，不产生软错误。非数组对象无法无损猜测为工具列表，仍如实记错。 |
| [#7454](https://github.com/QuantumNous/new-api/issues/7454) | Claude/OpenAI conversion drops file and document blocks, and turns url-source images into "data:;base64,%!s(&lt;… | 上游修复 | OpenAI file 经 MediaBlock 支持 PDF 和文本，Claude document 转 file 或文本，URL 图片经 claudeImageSourceURL 保留。无对应协议的媒体走转换诊断。 |
| [#7394](https://github.com/QuantumNous/new-api/issues/7394) | tiered_expr pre-consume reads the whole request body into memory even when the expression never calls param()… | 已有处理 | relay/helper/billing_expr_request.go 的 readsBody 开关仅在表达式读取 param 时加载请求体，其他路径仅快照所需信息。 |
| [#7393](https://github.com/QuantumNous/new-api/issues/7393) | Dashboard: charts drop real time buckets and fabricate empty ones when fewer than 7 buckets are returned | 修复 | dashboard/lib/charts.ts 按查询实际返回的小时、日、周聚合，不再以七个合成点替换稀疏记录，保留本地配色。 |
| [#7385](https://github.com/QuantumNous/new-api/issues/7385) | /v1/audio/speech 的 stream_format=audio 未实现实时流式透传 | 修复 | OpenaiTTSHandler 读到二进制后即时写出并 flush，PCM 按字节数计时，编码格式保留可寻址副本测时长。分段回归在第二段读取前验证第一段已送达。 |
| [#7338](https://github.com/QuantumNous/new-api/issues/7338) | OAuth 敏感操作验证在 IdP 返回 Cross-Origin-Opener-Policy 时必定失败 | 修复 | oauth-popup.ts 与 /oauth/$provider 在 COOP 切断 opener 后用本次弹窗随机同源通道，仍校验来源、意图、提供商和 state。Chrome 159 在本机两种 COOP 策略下的 bind、verify 均正常回传并关闭，未进入登录接口。 |
| [#7290](https://github.com/QuantumNous/new-api/issues/7290) | Claude 用量日志的 prompt_tokens 只记录未命中缓存的 fresh token，导致日志显示与 TPM／token 统计漏掉全部缓存输入 | 修复 | 新消费日志的 Claude 输入记未缓存输入、缓存读取及去重后的缓存写入之和，TPM 和看板沿用该列。单独保留 input_tokens_uncached，收费仍按原分项。未改写旧日志或历史聚合。 |
| [#7267](https://github.com/QuantumNous/new-api/issues/7267) | Users table quota display regressed after ea7cb0ba4 | 已有处理 | UserQuotaCell 同时显示余额及已使用量，quota-display.test.tsx 验证负余额、货币、键盘操作，并明确不显示进度条。保留现有设计。 |
| [#7229](https://github.com/QuantumNous/new-api/issues/7229) | 严重的计费BUG-图像缓存命中重复计费 | 修复 | Gemini 识别 cacheTokensDetails，合并分帧快照，按实报图片缓存抵扣重叠。无明细时仅剔除超过输入总数的确定重叠。回归覆盖 24643 输入、24503 缓存、22000 图像及不一致明细。 |
| [#7194](https://github.com/QuantumNous/new-api/issues/7194) | 最新版本视频模型生成成功后获取制品提示媒体预览失败，请重试，接口请问tasks状态为404 | 修复 | plugins/tasks/sora 对有成品链接的第三方响应使用无凭据媒体请求，官方和串联渠道保留 /content。完成态有可下载来源且缺 video_url 时补带公开任务 ID、需原授权的网关地址。/v1/tasks/:key 保留状态专用契约。 |
| [#7184](https://github.com/QuantumNous/new-api/issues/7184) | fix: SSRF allowed_ports string-slice config is not parsed correctly | 已有处理 | common/ssrf_protection_test.go 已覆盖持久化字符串端口及区间的解析。 |
| [#7177](https://github.com/QuantumNous/new-api/issues/7177) | Rerank channel is incorrectly recognized as embedding, causing test failure | 修复 | automaticChannelTestEndpoint 优先匹配 rerank，bge-reranker 不再被 bge- 的向量判断覆盖，路径与 DTO 共用端点。 |
| [#7175](https://github.com/QuantumNous/new-api/issues/7175) | Claude Messages 转 OpenAI Chat 时单元素 stop_sequences 被转换为 string，导致部分上游 400 | 已有处理 | ClaudeMessagesRequestToOpenAIChat 直接赋值 StopSequences，TestClaudeToChatKeepsSingleStopSequenceAsArray 已覆盖。 |
| [#7148](https://github.com/QuantumNous/new-api/issues/7148) | 内联图片 Base64 被计入文本 Token：Claude tool_result 与 Responses compact 本地估算异常（模板重提） | 修复 | Responses compact 复用普通 input 解析，Claude 已区分媒体块。回归验证内联图片 Base64 不计为文本。 |
| [#7130](https://github.com/QuantumNous/new-api/issues/7130) | TTFT延迟 网关设置了 SSE 响应头但在首个数据帧之前从不 flush | 按决策实现 | 维护者选择 D。将立即或延迟保活及间隔纳入可按模型和计价组选择的调度策略，保留继承全局设置的选项，见[第 8 条](#业务规则评审)。 |
| [#7123](https://github.com/QuantumNous/new-api/issues/7123) | 自定义首页 iframe 首屏语言/主题同步存在竞态，可能无法跟随中文 | 修复 | PublicPageFrame 在首页与关于页加载和偏好变化时同步最新语言及主题，延迟 250、1000、3000、6000 毫秒重发。仅接受当前 iframe 的 newapi:custom-home:ready 与 ack，卸载清理。 |
| [#7059](https://github.com/QuantumNous/new-api/issues/7059) | upstream TCP reset leaves Responses SSE without a terminal event | 修复 | relay_responses.go 对已发送事件但未收到终态的中断补一条 response.failed，沿用 ID 和序号，保留实际用量，不对已断开客户端写入。 |
| [#7040](https://github.com/QuantumNous/new-api/issues/7040) | 多密钥渠道所有 Key 自动禁用后，定期测试无法恢复渠道 | 修复 | 定期检查和批量测试仅在开启自动启用后按索引单独探测自动禁用项，跳过手动禁用。事务内重读渠道、凭据、时间和禁用状态，恢复成功项和路由，失败项保持禁用，正常轮询不放宽。 |
| [#7005](https://github.com/QuantumNous/new-api/issues/7005) | OaiStreamHandler 逐帧滞后转发,两级 new-api 串联时首字延迟被放大到「上游帧间隔」量级 | 修复 | OaiStreamHandler 原生 OpenAI 文本及工具帧到达即发。仅短暂缓存首个有效输出前的元数据，上限 32 帧且 64 KiB。 |
| [#6981](https://github.com/QuantumNous/new-api/issues/6981) | StreamScannerHandler drops upstream SSE comment heartbeats during active streams | 修复 | StreamScannerHandler 在已开始写入且允许保活时按序发中性 PING，不泄露原注释，忽略首帧前注释，不改变首字及用量。 |
| [#6978](https://github.com/QuantumNous/new-api/issues/6978) | 同一套餐未到期时续费，新订阅从购买时刻重新起算，提前续费损失剩余时长 | 按决策实现 | 维护者选择 D。管理员按套餐配置立即叠加、到期顺延或由用户选择。旧套餐默认立即生效，顺延中的套餐在开始前不发放权益。 |
| [#6972](https://github.com/QuantumNous/new-api/issues/6972) | 活跃登录会话数量已达上限。请在一台已登录的设备上打开“登录会话”，使用“退出其他登录会话”将其撤销。如果无法访问任何已登录设备，请重置密码以退出所有会话。 | 配置或预期 | service/auth_session_test.go 覆盖活跃会话上限、失效版本排除及签发速率上限。原报告缺少活跃记录与时间，保留服务端限制。 |
| [#6911](https://github.com/QuantumNous/new-api/issues/6911) | 订阅预扣成功但最终补扣溢出时未按 allow_wallet_overflow 扣除钱包差额 | 修复 | 订阅最终扣到上限，用户允许且没有禁止回退的活跃套餐时，钱包承担差额，可按既有规则产生欠款。同步请求同事务更新令牌，任务按提交时偏好处理，旧任务不新增扣款。日志和详情分别列金额。 |
| [#6885](https://github.com/QuantumNous/new-api/issues/6885) | 批量模式和标签模式同时启用时，批量模式无效 | 修复 | 渠道操作与共享工具栏都读选中 flatRows，移动端启用批量工具栏。table-refresh.test.tsx 展开标签后只勾选一个子渠道，验证计数与发给批量改标签接口的 ID。 |
| [#6877](https://github.com/QuantumNous/new-api/issues/6877) | &#91;bug?/feat req&#93;管理后台无明确提示、若不配置worker易暴露源站IP | 缓解 | Worker 设置新增显著直连提示、移除代理恢复直连时的二次确认和可选 WorkerRequiredEnabled。未配置代理且要求 Worker 时，服务端阻止 DoDownloadRequest、Webhook、Bark、Gotify。HTTP 开关只控制经 Worker 的明文目标。已有部署默认保持直连兼容，不替换站点出站策略，不承诺覆盖其他网络流量。 |
| [#6872](https://github.com/QuantumNous/new-api/issues/6872) | 使用日志里模型标签的颜色都变成一样了，看着好累 | 修复 | ModelBadge 为带供应商图标的模型也应用 StatusBadge 的稳定配色，保留图标、完整名称和复制操作。 |
| [#6864](https://github.com/QuantumNous/new-api/issues/6864) | 阿里视频任务轮询不支持多密钥模式（multi-key） | 修复 | 阿里多密钥任务保存提交密钥的 SHA-256 指纹，轮询按指纹重选，重排可用、移除报错，旧任务取首行。本地 HTTP 模拟已验证。 |
| [#6840](https://github.com/QuantumNous/new-api/issues/6840) | 集群部署注册验证码提示错误 | 修复 | model/account_email.go 将注册验证码和重置链接存于主库 auth_flows，按用途隔离，过期、失败次数和原子领取跨实例共享。各节点需使用相同 SESSION_SECRET。旧版本未投递的原因不能仅靠集群修复推断。 |
| [#6781](https://github.com/QuantumNous/new-api/issues/6781) | &#91;使用&#93; 使用日志不显示缓存以及invalid tool parameters | 证据不足 | relaykit 的 to_claude_messages_resp_test.go 测试混合工具调用和缓存保留，relay/channel/claude 覆盖标准 cache_read_input_tokens。报告只有客户端文字，无脱敏的 vLLM 原始 SSE、工具分片及 usage，不能推断非标准字段的计费语义。 |
| [#6775](https://github.com/QuantumNous/new-api/issues/6775) | 模型元信息不准确，例如vendor | 配置或预期 | controller/model_sync.go 预览来自管理员选择的远端 models.json、vendors.json。显式供应商优先，错误的 Venice 数据需在源修正或预览时取消选中供应商字段，不能强行覆盖站点归属。 |
| [#6752](https://github.com/QuantumNous/new-api/issues/6752) | IP白名单功能过滤的IP不对 | 配置或预期 | middleware/auth.go 与可信代理中间件使用同一 ClientIP。100.127 段不在默认可信代理范围，需确认反代传递正确地址并显式配置 TRUSTED_PROXIES，不放宽令牌白名单。 |
| [#6746](https://github.com/QuantumNous/new-api/issues/6746) | rerank模型配置后代理请求返回null | 修复 | 通用 RerankHandler 兼容顶层和 output.results，保留非零 prompt_tokens，缺少结果返回上游错误。原报告仅有截图，已对两种包络做回归。 |
| [#6688](https://github.com/QuantumNous/new-api/issues/6688) | 非 root 管理员无法管理订阅套餐：合规状态读取依赖 root-only 的 /api/option/，前端将 403 误判为"未确认合规" | 修复 | subscriptions-provider.tsx 使用登录用户可读的 /api/user/topup/info 里的 payment_compliance_confirmed，沿用后端条款版本检查。加载失败时仍禁用写入，不开放 /api/option/。 |
| [#6681](https://github.com/QuantumNous/new-api/issues/6681) | 兑换码的新值与修改页面的额度输入框，有值时，点击键盘的backspace键，删除到最后会强制显示为0 | 修复 | 兑换码额度允许空编辑态，空值不能提交，原始额度未编辑时继续保留最小单位精度。 |
| [#6661](https://github.com/QuantumNous/new-api/issues/6661) | API 密钥状态筛选把启用/过期当作互斥状态，导致「已过期」筛不全 | 修复 | SearchUserTokens 在分页前按实际到期时间、余额或旧标志筛选。启停意图独立保留，Redis 开关不再改变数据库状态。界面跨页请求和计数按重叠条件处理。 |
| [#6646](https://github.com/QuantumNous/new-api/issues/6646) | 点击功能页面极易触发500报错 | 证据不足 | 只有通用 500 截图，未给路径、请求或服务端错误，无法定位修改。 |
| [#6643](https://github.com/QuantumNous/new-api/issues/6643) | fix: Responses via Chat does not retry code-only rate limit SSE errors | 修复 | Responses 经 Chat 时识别只有 code 的 rate_limit_exceeded。首帧前返回 429，内容已发后只发一次 response.failed 并结算，测试覆盖两种顺序。 |
| [#6639](https://github.com/QuantumNous/new-api/issues/6639) | 高级自定义路由和模型映射同时设置时不能正确转发 | 未复现 | TestMappedClaudeToChatRouteMatchesClientAndForwardsUpstreamName 按原例设置正则及 model-think → model，实际 Anthropic 转 Chat 使用客户端别名匹配、请求体发送 model。启用请求体透传另受透传契约约束。 |
| [#6633](https://github.com/QuantumNous/new-api/issues/6633) | Waffo Pancake order.completed 因 buyer identity 返回邮箱而被拒绝，但 Webhook 仍响应 200 导致订阅未入账 | 修复 | Waffo Pancake 已验签回调按原订单及支付商查找，邮箱别名必须与原用户邮箱、回传买家及 USD 金额匹配。永久不匹配不入账，临时查库失败返回 503。测试核对重复通知只到账一次。 |
| [#6609](https://github.com/QuantumNous/new-api/issues/6609) | &#91;Billing&#93; Quota overdraft via TOCTOU race condition — concurrent requests bypass balance check | 已有处理 | model/quota_reserve.go 已使用 Redis 原子脚本及数据库条件更新，覆盖批处理、缓存拒绝与回滚。另修 #8368 的输出预留。信任额度和实际超出预估仍按现行结算规则处理。 |
| [#6594](https://github.com/QuantumNous/new-api/issues/6594) | Responses terminal failures are recorded as successful EOF and preserve channel affinity | 已有处理 | ObserveResponsesOutcome 保留失败码，appendStreamStatus 记 error。MarkRequestPolicySuccess 不会为失败流记成功亲和。已验证原生失败事件不重复，下游已开始时不强行改 HTTP 状态。 |
| [#6584](https://github.com/QuantumNous/new-api/issues/6584) | 协议问题 | 缓解 | VendorAPIBase 归一 DeepSeek、MiniMax 和百炼的 Anthropic SDK 前缀。TestVendorAnthropicAndModelListPaths 验证转发与模型列表，显式代理仍用所填主机，未用商业凭据联调。 |
| [#6565](https://github.com/QuantumNous/new-api/issues/6565) | 硅基流动无法查询到余额 | 修复 | controller/channel-billing.go 使用硅基流动渠道实际地址，兼容字符串及数字金额，按币种换算。未标币种的国内官方地址按人民币，其他代理保留原美元口径。解析失败不覆盖旧余额。 |
| [#6555](https://github.com/QuantumNous/new-api/issues/6555) | 前端启动一段时间后乱码 | 缓解 | middleware/frontend_static.go 原以子串识别 gzip，明确 q=0 的请求也可能收到压缩字节。现在按编码及权重判断，明文与压缩均声明 Vary，首页回退也检查禁用。缺少 1Panel 故障时实际响应头，未断言这是唯一原因。 |
| [#6552](https://github.com/QuantumNous/new-api/issues/6552) | 渠道没有按照优先级进行调度 | 未复现 | 普通首选在缓存及直查路径均按最大优先级选取，映射不改变优先级。亲和、固定渠道和重试会改变结果，已修相关 #6095。 |
| [#6547](https://github.com/QuantumNous/new-api/issues/6547) | v1.0.0-rc.22在流式响应时偶发scanner_error错误 | 已有处理 | helper.NewStreamScanner 使用 STREAM_SCANNER_MAX_BUFFER_MB，默认 128 MiB，非 bufio 的 64 KiB 默认值。单行超配置仍会报错。 |
| [#6544](https://github.com/QuantumNous/new-api/issues/6544) | 从右到左方向时，Sidebar位置错误 | 修复 | AppSidebar 读取 DirectionProvider，根据方向为桌面栏和移动抽屉明确指定左右侧。Switch 的滑块同步反向移动。 |
| [#6521](https://github.com/QuantumNous/new-api/issues/6521) | 单模型 endpoints 配置会覆盖同 Endpoint Type 的 API sample，影响模型广场其他模型详情展示 | 修复 | model/pricing.go 将自定义路径和方法放入每个模型的 endpoint_overrides，仅全局共享默认端点。模型详情按当前模型读取。 |
| [#6516](https://github.com/QuantumNous/new-api/issues/6516) | Upstreams with TLS-fingerprint filtering (e.g. MiniMax) return 1004 on a Go 1.25 build — bisected to the Go v… | 按决策实现 | 维护者选择 B。为管理员增加 MiniMax 授权错误排查提示，保留当前工具链和 TLS 安全设置，见[第 14 条](#业务规则评审)。 |
| [#6510](https://github.com/QuantumNous/new-api/issues/6510) | 内存缓存与数据库路径的渠道权重比例不一致（weight vs weight+10） | 修复 | model/ability.go 与 channel_cache.go 共用权重选择，去掉数据库路径的额外 10 和区间偏差。全零时均匀抽取。 |
| [#6476](https://github.com/QuantumNous/new-api/issues/6476) | 充值折扣在 Stripe 上不应用 | 上游修复 | ba83a025c、11976406b 统一 Stripe 预览与 Checkout 折扣、购买单位和最小币种精度，TestStripeCheckoutQuote 验证结算和历史快照。 |
| [#6470](https://github.com/QuantumNous/new-api/issues/6470) | Responses 图片生成工具固定使用 GPT Image 1 价格 | 已有处理 | setting/operation_setting/tools.go 支持 image_generation 及模型覆盖和显式零价，按完成产物计费。定价键为请求计价模型，按子工具型号、尺寸组合另设价需单独决策。 |
| [#6401](https://github.com/QuantumNous/new-api/issues/6401) | 用户无法绑定邮箱 | 已有处理 | 绑定流程使用 model/email_binding.go 的共享 AuthFlow，复核会话、授权、旧新邮箱、时限与失败次数。注册与重置的跨节点共享见 #6840。 |
| [#6396](https://github.com/QuantumNous/new-api/issues/6396) | fix: Responses→Chat 转换丢失工具调用历史的 reasoning_content | 已有处理 | oai_responses/to_oai_chat_req.go 将可见 reasoning 与下一条 assistant 工具调用关联，工具输出或 user 清除暂存，独立推理不会插为用户消息。 |
| [#6370](https://github.com/QuantumNous/new-api/issues/6370) | default theme: homepage Notice dialog does not auto-popup, and "close for today" state is never wired up | 修复 | 首页通过共享 useNotifications、Dialog、RichContent 展示非空公告，区分本次关闭与今日关闭，沿用本地日期持久化和已读状态。home.test.tsx 验证重访和日期变化。 |
| [#6362](https://github.com/QuantumNous/new-api/issues/6362) | 邀请人奖励为 0 时邀请人数未增加 | 修复 | User.recordSignupRewards 合并两条注册后的统计路径。合规开启时零奖励也更新人数并触发升组，已有邀请余额、历史奖励保持不变。 |
| [#6333](https://github.com/QuantumNous/new-api/issues/6333) | Rate limits can easily be bypassed | 按决策实现 | 并发选 B，钱包与套餐独立计数，渠道设共享上限。频率选 C，用户组个人总上限与计价组限额可独立启停，同时启用时两者都生效。全部限制由管理员在后台配置，见[第 5 条](#业务规则评审)。 |
| [#6296](https://github.com/QuantumNous/new-api/issues/6296) | 系统设置 - 侧边栏模块 - 控制台区域 - 绘制日志开关错误控制了任务日志功能的显示与隐藏 | 修复 | Media Tasks 已合并 MjProxy，旧 drawing 书签也重定向至 task。将系统和个人设置收为一个媒体任务开关，兼容旧任一开启的值，切换同时写两个键，保留现有合并页面。 |
| [#6294](https://github.com/QuantumNous/new-api/issues/6294) | fix: buffer Claude SSE for non-stream clients | 修复 | 非透传 Messages 请求保持非流式意图，按块整合原生 SSE 文本、thinking、签名、引用、工具参数及累计 usage，message_stop 后走原 JSON 计量，错误或缺终态不输出半成品。 |
| [#6265](https://github.com/QuantumNous/new-api/issues/6265) | Cloudflare 渠道未使用有效上游 Usage 导致 Reasoning Token 漏算 | 修复 | Cloudflare Chat 的 JSON 与 SSE 优先使用上游有效用量并保留 reasoning_tokens，缺失或全零才估算。内部请求用量，客户端选择关闭时过滤用量帧并保留内容。 |
| [#6260](https://github.com/QuantumNous/new-api/issues/6260) | OpenAI image_url blocks are not converted inside Claude tool_result content | 修复 | relaykit 在 Claude tool_result 中保留图片和文件，原生 Claude 内容块原样保留。 |
| [#6244](https://github.com/QuantumNous/new-api/issues/6244) | API密匙模块，编辑API密匙功能相比以前版本更难用，部分内容无法精准修改 | 修复 | 密钥编辑可在货币与剩余额度单位间切换，使用共享 format 换算，保留 DateTimePicker 的秒级输入。实测 500003 单位和 13:22:49 切换后准确提交。 |
| [#6239](https://github.com/QuantumNous/new-api/issues/6239) | OpenAI Chat 流已有部分输出后超时仍补 usage + &#91;DONE&#93;，调用方无法感知异常 | 修复 | 原生 Chat 有输出后超时、读错或裸 EOF 且缺少终态，发错误事件并保留已生成用量，不伪造正常 &#91;DONE&#93;，不重试。 |
| [#6230](https://github.com/QuantumNous/new-api/issues/6230) | xAI的工具计费缺失/xAI的Chat端点的思考Token计费缺失等问题。 | 修复 | xAI Chat 与 Responses 使用供应商工具明细，旧 x_search_calls 支持单独配置 x_search 价格，当回执含帖子或资料数时只按新单位结算。Chat 推理合并一次，Responses 保留 output_tokens_details。TestServerToolUsageAcrossChatAndResponses 覆盖四种路径与计量上限。 |
| [#6215](https://github.com/QuantumNous/new-api/issues/6215) | 4 位 aff_code 在用户量较大时频繁碰撞并导致注册失败 | 修复 | model/user.go 新邀请码 12 位，唯一索引冲突后仅针对 aff_code 重试。三库用已软删用户的占用码触发重试，验证旧链接、重复用户名和历史账号补码。 |
| [#6152](https://github.com/QuantumNous/new-api/issues/6152) | Passkey 不可用时安全验证仍首选 Passkey，且个人资料仍允许注册 | 修复 | 验证器已过滤不可用方法。PasskeyStatus 另回传全局注册开关，安全页在发起二次验证前禁用按钮并提示。服务器继续检查启用状态与授权凭据。 |
| [#6132](https://github.com/QuantumNous/new-api/issues/6132) | 注册bug，版本升级导致无法发送验证码、集群模式下数据不一致导致无法注册 | 修复 | model/account_email.go 将注册验证码和重置链接存于主库 auth_flows，按用途隔离，过期、失败次数和原子领取跨实例共享。各节点需使用相同 SESSION_SECRET。旧版本未投递的原因不能仅靠集群修复推断。 |
| [#6125](https://github.com/QuantumNous/new-api/issues/6125) | 用户权限的日志查看范围需要限制 | 修复 | 重试开始后上一条错误以内部类型保存。用户查询、导出、按令牌查询在分页前排除，管理员仍按错误检索。未选到下个渠道时保留最终失败。历史错误不推断重试状态，原有用户脱敏继续生效。 |
| [#6121](https://github.com/QuantumNous/new-api/issues/6121) | channel test auto-detection sends gpt-image-2 to chat completions | 修复 | GPT Image 与火山 Seedream 的渠道测试自动选择图片生成接口并生成 ImageRequest。 |
| [#6099](https://github.com/QuantumNous/new-api/issues/6099) | WebP 图片解析依赖存在已公开的崩溃风险 | 已有处理 | Go 官方 GO-2026-5061 和 GO-2026-4961 的修复版本分别为 x/image v0.43.0 和 v0.42.0，本仓库为 v0.49.0。 |
| [#6095](https://github.com/QuantumNous/new-api/issues/6095) | 开启内存缓存时渠道自动禁用导致重试下标错位，跳过下一优先级渠道 | 修复 | ChannelPriorityCursor 按同组同模型上次实际优先级继续，缓存移除渠道后与数据库直查均不跳档。四档用例覆盖两次禁用和最低档重试。 |
| [#6075](https://github.com/QuantumNous/new-api/issues/6075) | Codex (ChatGPT subscription) chat/completions→responses conversion fails with "invalid character 'e'" because… | 修复 | relay/chat_completions_via_responses.go 对缺失类型头、text/plain 做有界前缀识别，兼容 event、data、注释并保留原始字节和关闭语义。覆盖短 JSON。 |
| [#6050](https://github.com/QuantumNous/new-api/issues/6050) | 充值页自定义金额输入未做防抖，连续 onChange 会打满全局 API 限流并连带影响同页面其它接口 | 修复 | usePayment 将连续键入的报价合并为 300ms 后最后一次。预设和支付确认立即请求，清空、换渠道和卸载会取消等待且废弃过时报价。 |
| [#6011](https://github.com/QuantumNous/new-api/issues/6011) | 非 Claude 用量日志有缓存命中时详情页不显示缓存读取价格 | 修复 | usage-logs 的单价明细按实际缓存数量和记录倍率展示，不依赖 Claude 标志。列表、卡片、详情和 CSV 共用写入总量。保留分档表达式与按次价格，不改变服务端结算。当前代码已无旧 real_cost_usd 路径。 |
| [#5961](https://github.com/QuantumNous/new-api/issues/5961) | 客户端请求 /v1/responses 端点时，在渠道管理中设置的系统提示词未生效，但是请求 /v1/chat/completions 就会生效。 | 修复 | PrepareResponsesRequest 为非透传 HTTP 和 WebSocket 应用渠道系统提示，默认保留原指令，开启覆盖时前置。补测流式请求四种组合，覆盖标记只写一次。 |
| [#5938](https://github.com/QuantumNous/new-api/issues/5938) | Responses→Chat conversion drops mcp tools | 修复 | Responses → Chat 仅展开带函数定义的 mcp_server 与 namespace，原生远程 MCP 不伪造本地函数。 |
| [#5907](https://github.com/QuantumNous/new-api/issues/5907) | 首页 URL iframe 缺少 allow-same-origin 导致被嵌页面自定义字体失效（rc.16 回归） | 按决策实现 | 维护者选择 C，默认隔离，仅对独立部署的可信外部首页开放兼容模式，见[第 17 条](#业务规则评审)。 |
| [#5834](https://github.com/QuantumNous/new-api/issues/5834) | 非流式 + 流式响应含非 OpenAI 字段 (name/audio_content/input_sensitive/service_tier/base_resp) — 违反 OpenAI Chat Completio… | 配置或预期 | 默认保留厂商响应扩展。ForceFormat 可按 Chat DTO 重新序列化，不能全局删去音频、推理、服务分层等其他用户依赖的字段。 |
| [#5833](https://github.com/QuantumNous/new-api/issues/5833) | SSE 流式响应最后一个 chunk 多发 message 块 — 违反 OpenAI 流式规范 | 修复 | MiniMax 在已发增量的终止帧删掉重复的 message，保留 delta 与 finish_reason。测试覆盖累计文字只出现一次。 |
| [#5828](https://github.com/QuantumNous/new-api/issues/5828) | 旧版流式渠道在客户端断开后可能泄漏上游读取 goroutine | 修复 | Cohere、智谱、PaLM、讯飞取消无缓冲通道和独立读取协程。CloseStreamOnCancel 中断读，讯飞握手传入上下文，断开不写成功尾帧。阻塞管道测试已过，未连接商业上游。 |
| [#5816](https://github.com/QuantumNous/new-api/issues/5816) | 非 200 响应分支未关闭 HTTP response body | 修复 | controller/channel-billing.go 余额请求确认返回后立即 defer Close。模型列表已在读取前 defer，旧 Suno 路径已迁移任务插件。 |
| [#5804](https://github.com/QuantumNous/new-api/issues/5804) | 同步上游模型更新不会自动删除模型吗？ | 按决策实现 | 维护者选择 D，并要求支持管理员通知。[渠道同步](controller/channel_upstream_update.go) 支持按渠道配置人工确认、自动移除或自动暂停与恢复，见[第 7 条](#业务规则评审)。 |
| [#5698](https://github.com/QuantumNous/new-api/issues/5698) | Process OOM under sustained non-streaming /v1/responses: ReadAll buffering, zero RELAY_TIMEOUT, and per-user … | 缓解 | Responses 原生及转换的 JSON 按实际读入字节限制 MAX_RESPONSES_BODY_MB，默认 128，0 关闭。已测有无 Content-Length 和上限。未复现数小时高并发 OOM，单条上限不能限制并发总内存。 |
| [#5665](https://github.com/QuantumNous/new-api/issues/5665) | glm-5.2 使用chat completion格式API对接上游，不会透传web_search参数 | 已有处理 | ToolCallRequest.raw 保留非函数工具的扩展字段。TestChatWebSearchToolRoundTrip 验证 GLM web_search 的 enable、search_result、search_engine 和 count 完整往返。 |
| [#5661](https://github.com/QuantumNous/new-api/issues/5661) | v1.0.0-rc.14在用户使用完订阅之后无法自动切换到余额使用了 | 已有处理 | NewBillingSession 的 subscription_first 在预扣不足且所有活跃套餐允许时转钱包，subscription_only 不回退。 |
| [#5655](https://github.com/QuantumNous/new-api/issues/5655) | 模型部署bug | 修复 | pkg/ionet、create-deployment-drawer.tsx 按当前 CaaS /hardware 的 data 数组和旧 data.hardware 解析可用量，保留地区和字符串标识。缺字段或加载失败单独提示，切换硬件、GPU 后旧地点不能提交。模拟新旧接口和抽屉交互通过，未连接实际账号或开通付费容器。 |
| [#5640](https://github.com/QuantumNous/new-api/issues/5640) | Channel tag aggregate label is truncated in card view | 修复 | ChannelCard 对聚合类型取消负边距裁切，允许操作区换行。标签展开按钮补可读名称与状态，保留原卡片结构。 |
| [#5639](https://github.com/QuantumNous/new-api/issues/5639) | Custom OAuth provider icons are not rendered in the new UI | 修复 | CustomOAuthIcon 复用钱包的 HTTPS 图片校验和 ReactIconByName，识别七个预设名，统一登录、注册、个人与管理员绑定、提供商表格。未识别或图片失败时回退为链接图标。 |
| [#5638](https://github.com/QuantumNous/new-api/issues/5638) | Custom Home/About URL iframes do not trigger public header scroll state | 修复 | URL 自定义页面使用 PublicHeader 紧凑模式，父页面无需探测跨域滚动。内建页面仍随窗口滚动变化。 |
| [#5561](https://github.com/QuantumNous/new-api/issues/5561) | 订阅套餐到期后用户分组未退回原分组（续费/叠加场景） | 修复 | CreateUserSubscriptionFromPlanTx 给同组续订保留原组。到期和手动终止只沿连续的同组授权回溯，保留显式退组规则，手动换组和中断的旧链不回退。 |
| [#5557](https://github.com/QuantumNous/new-api/issues/5557) | Stripe 支付金额与发送到后台的支付金额不一致 | 上游修复 | ba83a025c、11976406b 统一 Stripe 预览与 Checkout 折扣、购买单位和最小币种精度，TestStripeCheckoutQuote 验证结算和历史快照。 |
| [#5530](https://github.com/QuantumNous/new-api/issues/5530) | Claude 渠道走 /v1/chat/completions 时 thinking 块被合并到 content（API 转发路径），"思维链转内容"开关无效 | 已有处理 | ClaudeToChatThinkingBlocks 和流式转换区分 reasoning_content 与正文。ThinkingToContent 开关才显式折入正文。 |
| [#5498](https://github.com/QuantumNous/new-api/issues/5498) | SD2.0异步视频任务如果用户没提交seconds参数，系统默认按4秒扣费，但实际生成10秒的视频，上游是按10秒扣费 | 已有处理 | plugins/tasks/doubao/plugin.js 的 extractUsage 未给时长时按对应模型最长时长预留，完成时以实际用量覆盖，已无固定四秒的假设。 |
| [#5485](https://github.com/QuantumNous/new-api/issues/5485) | Redis enabled 时邮箱验证码应支持跨实例共享，避免多副本部署中绑定邮箱校验失败 | 已有处理 | 绑定流程使用 model/email_binding.go 的共享 AuthFlow，复核会话、授权、旧新邮箱、时限与失败次数。注册与重置的跨节点共享见 #6840。 |
| [#5467](https://github.com/QuantumNous/new-api/issues/5467) | &#91;火山方舟&#93; seed_2.0_pro 未归一化 content array，导致 Qwen Code 等 Agent CLI 422 | 修复 | 火山 seed-2-0-pro 纯文本数组合并为字符串，混合内容保留结构。 |
| [#5446](https://github.com/QuantumNous/new-api/issues/5446) | Potential cross-request response mixing between different tokens under the same user | 证据不足 | 旧版本报告缺少上下游独立请求记录。当前 StreamScannerHandler 在归还 Gin 上下文前取消、关 body 并等待全部协程。已补旧渠道的同步读取，未确认跨请求内容混用。 |
| [#5440](https://github.com/QuantumNous/new-api/issues/5440) | Anthropic API 的 cacheRead 应该计入数据看板的总 token 数 | 修复 | 新消费日志的 Claude 输入记未缓存输入、缓存读取及去重后的缓存写入之和，TPM 和看板沿用该列。单独保留 input_tokens_uncached，收费仍按原分项。未改写旧日志或历史聚合。 |
| [#5419](https://github.com/QuantumNous/new-api/issues/5419) | v1.0.0-rc.10：settleTestQuota() 漏算 CacheTokens × CacheRatio，导致带缓存的模型测试扣费虚高 | 修复 | service.ChannelTestQuota 与正式请求共用缓存、分组、按次价格及阶梯表达式计算，仅写测试日志。回归验证 1.7 倍率与缓存、按次、Claude 组合。 |
| [#5378](https://github.com/QuantumNous/new-api/issues/5378) | /v1/audio/transcriptions接口不支持流式请求 | 修复 | OpenaiSTTHandler 识别上游 text/event-stream，保留事件名并按事件刷新，提取末帧 usage，普通 JSON 保留原路径。 |
| [#5335](https://github.com/QuantumNous/new-api/issues/5335) | OpenAI 格式请求转 Claude 时 cache_control 被转换层丢弃，导致 Prompt Cache 永不命中 | 已有处理 | Chat 转 Claude 的 system、正文、工具和多媒体块均通过 MessageCache 传递受支持的提示缓存，受四断点及顺序约束。已有 TestChatClaudeCacheControl。 |
| [#5299](https://github.com/QuantumNous/new-api/issues/5299) | 模型广场显示了模型的价格，分组和模型里显示未设置价格? | 已有处理 | model/model_pricing_config.go 提供 configured 与 effective，model-pricing-panel 使用 effective 展示内置值、表达式和插件变体。旧版区分缺省与未配置的问题未在新版复现。 |
| [#5253](https://github.com/QuantumNous/new-api/issues/5253) | 数据看板的统计次数和额度以及使用日志的额度计算存在问题，失败的不应该计算在内 | 修复 | 新提交的任务保存原统计时段、组、模型和节点。差额仅调整金额，失败全退减一次，立即失败跳过看板。合并模型日志统计扣除退款，保留单类型过滤、原始请求计数和审计流水。无快照的旧任务不改写看板。 |
| [#5236](https://github.com/QuantumNous/new-api/issues/5236) | UpdateUser 缺少 group 校验 — 可写入不存在的用户组 | 已有处理 | controller/user.go 的 UpdateUser 对变更后的用户组调用 ContainsUserGroup，无效值拒绝保存。 |
| [#5218](https://github.com/QuantumNous/new-api/issues/5218) | 定期渠道测试失效 | 已有处理 | controller/system_task_handlers.go 的 channelTestHandler 读取监控开关和分钟间隔，交给系统任务执行并记录历史。旧版报告缺少当前任务记录及节点配置。 |
| [#5215](https://github.com/QuantumNous/new-api/issues/5215) | 两处自定义 OIDC / OAuth 提供商的绑定/自动创建 错误 | 部分解决 | 自定义绑定按 slug 和 state 处理，model/user.go 删除时同步清理绑定，user-binding-dialog.tsx 展示 provider_user_id。内置 OIDC 改用后端发现。未复现特定站点换令牌失败，不默认将邮箱或用户名相同的账号合并。 |
| [#5174](https://github.com/QuantumNous/new-api/issues/5174) | 用户编辑抽屉可能被过期用户详情请求覆盖 | 修复 | 用户详情和额度调整后刷新共用按用户 ID 加载的 effect，切换或关闭后忽略迟到响应。详情不匹配时禁止提交，回归测试模拟 A 在 B 后返回。 |
| [#5156](https://github.com/QuantumNous/new-api/issues/5156) | OIDC不支持 OpenID Connect RP-Initiated Logout | 按决策实现 | 维护者选择 D。[退出流程](controller/auth_session.go) 先撤销本站会话。按 OIDC 平台独立配置切换账号和统一退出，默认只退出本站，见[第 16 条](#业务规则评审)。 |
| [#5139](https://github.com/QuantumNous/new-api/issues/5139) | AddToken/UpdateToken 缺少 group 校验 — 可创建越权 token | 已有处理 | controller/token.go 创建和变更组时检查 IsUserSelectableGroup 与动态准入。Auto 列表另行校验，旧组未变更时保留原值。 |
| [#5137](https://github.com/QuantumNous/new-api/issues/5137) | Quota-related schema fields still use int/integer instead of bigint | 已有处理 | 实查新建库及升级库，MySQL 和 PostgreSQL 的 users.quota、used_quota、aff_quota、aff_history、tokens.remain_quota、logs.quota 与 quota_data.quota 均为 bigint。SQLite INTEGER 支持有符号 64 位。保留旧窄列库的启动检查。 |
| [#5064](https://github.com/QuantumNous/new-api/issues/5064) | 模型测试计费漏乘分组倍率：日志显示 default 1.7x，但实际扣费按 1x 计算 | 修复 | service.ChannelTestQuota 与正式请求共用缓存、分组、按次价格及阶梯表达式计算，仅写测试日志。回归验证 1.7 倍率与缓存、按次、Claude 组合。 |
| [#5040](https://github.com/QuantumNous/new-api/issues/5040) | 前后端稳定性问题 | 修复 | 新建抽屉关闭和重开时已清空表单，useChannelModelDiscovery 忽略往次响应。增加表单同步互斥并验证两次连续提交只产生一个创建请求。缺少原 500 堆栈，不能归因数据库。 |
| [#5020](https://github.com/QuantumNous/new-api/issues/5020) | gemini渠道ConvertImageRequest字段错误 | 修复 | Imagen Standard、Ultra 的 2048×2048 请求映射为 2K，Fast 维持原规格。 |
| [#5004](https://github.com/QuantumNous/new-api/issues/5004) | 数据板面页中统计信息不准确，以总token数为例 | 缓解 | 已修 Claude 漏计缓存所致的聚合缺口，跨供应商比对仍需同一时区、范围和请求明细。历史数据不倒推。 |
| [#4990](https://github.com/QuantumNous/new-api/issues/4990) | 如何合理的设置上游，以避免非官方渠道的混杂？ | 配置或预期 | SYNC_UPSTREAM_BASE 需同时提供所选语言的模型及供应商目录，名称精确匹配且预览区分 missing_upstream 与 missing_vendor。TestModelManagementDatabaseMatrix 覆盖添加、选择覆盖项、过期版本和同步。 |
| [#4980](https://github.com/QuantumNous/new-api/issues/4980) | &#91;Feature&#93; 新版前端用户菜单不能按组进行筛选 | 修复 | users-table.tsx 和 SearchUsers 已按角色、用户组筛选。新增用户时也可选用户组，服务端 CreateUser 已校验存在性并保留独立权限检查。 |
| [#4973](https://github.com/QuantumNous/new-api/issues/4973) | 新前端模式中，只要新添加的渠道，测试都会报错invalid character '&lt;' looking for beginning of value | 缓解 | 渠道测试遇到 HTML 响应时提示核对基础地址与代理，不再把 HTML 当 JSON 解码或回显网页。TestChannelTestRejectsHTML 已过。未复现报告中旧版编辑器保存差异。 |
| [#4931](https://github.com/QuantumNous/new-api/issues/4931) | Claude Code + New API + CC switch，文本对话基本正常，图片无法上传读取。 | 缓解 | relaykit 测试覆盖 Claude 工具结果图文、图片转 Responses 和 Gemini 工具历史。未拿到 CC Switch 发出的原始报文，不能确认其特定客户端组合。 |
| [#4895](https://github.com/QuantumNous/new-api/issues/4895) | 模型倍率展示问题 | 配置或预期 | model-helpers.ts、model-card.tsx 按选中计价组倍率、用户组折扣或专用覆盖和币种展示，非 1 时本来就与基础价不同。保留 fork 的分解提示和折扣，未取得原分组与汇率。 |
| [#4807](https://github.com/QuantumNous/new-api/issues/4807) | Email Verification is used for spam bombing | 修复 | middleware/email-verification-rate-limit.go 在原有 IP 限制外为注册与找回密码共用收件地址限额，可用环境变量收紧。跨节点计数依赖共享 Redis，失联后仍有进程内限制。 |
| [#4781](https://github.com/QuantumNous/new-api/issues/4781) | 我设置1：2到账 也就是充值10元实付5元就可以 前端是正常显示的 但是点一下支付宝就需要按到账金额来充值 | 已有处理 | controller/topup.go 预览与易支付发起共用 quantity.payMoney，按购买量、单价、分组系数和折扣计算实付。 |
| [#4753](https://github.com/QuantumNous/new-api/issues/4753) | 订阅价格能否放大 | 已有处理 | subscription-plans-card.tsx 价格已用 text-2xl 加粗。属于视觉偏好。 |
| [#4733](https://github.com/QuantumNous/new-api/issues/4733) | qwen多模态，内存增长异常 | 缓解 | 已修复内存请求体关闭后持有底层切片，补响应体限额和取消清理，未用报告的生产负载重现 Qwen 多模态的内存曲线。 |
| [#4722](https://github.com/QuantumNous/new-api/issues/4722) | Docker run方式部署，Mysql用户名兼容文本 | 修复 | model/main.go 新增可选的 SQL_DSN_USER、LOG_SQL_DSN_USER，覆盖 DSN 中的占位用户名，保留原密码和连接参数。主库和独立日志库分别用含冒号的 MySQL 测试账户连接成功。 |
| [#4697](https://github.com/QuantumNous/new-api/issues/4697) | /v1/messages streaming for qwen3.6-plus lacks content_block_stop/message_delta/message_stop, causing Claude C… | 已有处理 | TestOaiStreamHandlerClaudeFinalizesOnlyCleanOutput 和 ClaudeUsageBetweenDeltas 覆盖有内容且正常终止时只发一次 block_stop、message_delta、message_stop。非正常截断不伪装完成，缺少报告渠道的原始 SSE。 |
| [#4694](https://github.com/QuantumNous/new-api/issues/4694) | 分组与模型定价设置里面系统自带的模型在那里删除 | 配置或预期 | 删除自定义价格会恢复内置缺省价。可移除渠道模型或关闭其元数据，清空整个内置价表会影响未配置渠道，未代替管理员执行。 |
| [#4679](https://github.com/QuantumNous/new-api/issues/4679) | &#91;docs&#93; 文档介绍有误 | 外部 | 宝塔特定版本的重建按钮和外部部署文档不在当前网关代码中。 |
| [#4656](https://github.com/QuantumNous/new-api/issues/4656) | 遇到opencode通过newapi接入minimax2.5，minimax输出几个tokens后就无输出，直到超时失败；但不经过newapi，直接访问上游minimax就没有这个问题。必现 | 证据不足 | 旧版 MiniMax 中途停顿没有原始流或日志。现已修复逐帧滞后、心跳与请求取消，未确认供应商侧具体断点。 |
| [#4609](https://github.com/QuantumNous/new-api/issues/4609) | 部分场景（如视频生成退款等）的日志没有 request-id | 修复 | 任务差额与退款日志沿用 TaskExecutionSnapshot.RequestID，复用既有索引。旧任务无快照时独立生成，避免空值。 |
| [#4579](https://github.com/QuantumNous/new-api/issues/4579) | v1.0.0-rc.2 编辑分组，会一直显示在编辑默认分组 | 已有处理 | group-ratio-visual-editor 用 editingRowId 指向选中行，user-group-config-sheet 标题直接使用传入的 groupName。保留本地计价组与用户组的双表单。 |
| [#4556](https://github.com/QuantumNous/new-api/issues/4556) | 渠道里添加多个模型，同一分组，创建令牌，模型限制列表只显示该渠道下第一个模型 | 已有处理 | controller/user.go 的 GetUserModels 枚举目标组内全部模型并去重，密钥抽屉逐个生成选项。 |
| [#4546](https://github.com/QuantumNous/new-api/issues/4546) | xAI images edits 未转换图片输入导致 grok-imagine 图生图失败 | 修复 | relay/channel/xai/image.go 按文件签名转换表单和 JSON 单图、多图为 xAI 的 image/images JSON，保留比例、返回格式和数量，拒绝 mask、缺图和超量。TestXAIEditWireFormat 模拟上游并断言最终预扣。 |
| [#4543](https://github.com/QuantumNous/new-api/issues/4543) | ClaudeCode 使用 OpenAI 格式接入的 Deepseek V4 上游会遇到 400 &#96;reasoning_content&#96; 报错 | 修复 | Claude → Chat 对映射后的 DeepSeek 目标仅在 assistant 工具回合回传显式 thinking。忽略 redacted_thinking 和其他目标。测试覆盖命名空间及非 DeepSeek。 |
| [#4541](https://github.com/QuantumNous/new-api/issues/4541) | Codex channel affinity can prevent retry/failover on retryable 429 | 配置或预期 | DecideRelayRetry 遵守显式 strict 及旧 SkipRetryOnFailure。使用允许回退的会话模式可按状态码重试，MarkChannelAffinityUsed 保留优先级偏移。不覆盖管理员的固定会话选择。 |
| [#4522](https://github.com/QuantumNous/new-api/issues/4522) | AWS Claude /v1/messages 流式响应会覆盖模型重定向后的 upstream_model_name | 修复 | Claude 流式响应通过 ObserveResponseModel 记录返回模型，保留实际映射模型。 |
| [#4517](https://github.com/QuantumNous/new-api/issues/4517) | Vertex AI Embedding returns 500 Internal Server Error while Chat Completion works fine | 修复 | relay/channel/vertex 支持文本 :predict 和 Gemini Embedding 2 :embedContent 两种协议，按统计换算输入量，返回 float 或 base64。拒绝混合输入、单向量接口的多条输入、上游缺向量。 |
| [#4512](https://github.com/QuantumNous/new-api/issues/4512) | 控制台关闭playground之后，用户侧可以通过实际的url访问 | 修复 | 路由加载不再只读旧的 localStorage，等待共享状态请求，管理员关闭模块、分区或读取失败时不进入。status-query.test.tsx 覆盖缓存失效后的刷新。侧栏设置仅管理页面入口，不改变服务端 API 授权。 |
| [#4494](https://github.com/QuantumNous/new-api/issues/4494) | 订阅"购买上限" 实现为终身累计，与 UI 文案不一致 | 已有处理 | 最大购买次数仍按累计记录计算，subscriptions-mutate-drawer 已明确说明过期也计数和零值不限。 |
| [#4487](https://github.com/QuantumNous/new-api/issues/4487) | DeepSeek V4 channel test returns 404 when gpt-5.3-codex is mapped to deepseek-v4-pro | 修复 | 自动测试按 ResolveMappedModel 多跳映射后的名称选端点，GPT Codex 映射到 DeepSeek 使用 Chat，计价仍用入口模型。 |
| [#4484](https://github.com/QuantumNous/new-api/issues/4484) | 修正 Stripe Checkout 在 Safari 被封鎖與 test/live customer id 混用問題 | 修复 | Stripe 充值、订阅使用当前页跳转，避开异步弹窗限制。仅在 Stripe 明确拒绝不存在的 customer 时不带该 ID 重试一次，不重放超时或价格错误。沿用单列保存，未新增两套客户档案。 |
| [#4483](https://github.com/QuantumNous/new-api/issues/4483) | fix: 前端计费显示缺少 cache_creation_tokens | 修复 | usage-logs 的单价明细按实际缓存数量和记录倍率展示，不依赖 Claude 标志。列表、卡片、详情和 CSV 共用写入总量。保留分档表达式与按次价格，不改变服务端结算。当前代码已无旧 real_cost_usd 路径。 |
| [#4476](https://github.com/QuantumNous/new-api/issues/4476) | 改进说明：Veo 不得走 generateContent / chat，需走 Vertex 长运行视频接口 | 已有处理 | plugins/tasks/vertex-ai 使用 predictLongRunning 和 fetchPredictOperation，Veo 从视频任务入口提交。普通 Chat 和 generateContent 不负责视频长任务。 |
| [#4466](https://github.com/QuantumNous/new-api/issues/4466) | 错误：获取上游模型失败: connection reset by peer | 配置或预期 | controller/model_sync.go 使用 SYNC_UPSTREAM_BASE 指定元数据源，连接被对端重置无法本地复现。可指向自建兼容源，未强制改用第三方代理。 |
| [#4429](https://github.com/QuantumNous/new-api/issues/4429) | 用户额度低于信任额度发生异常时预扣费泄漏 | 修复 | controller/relay.go 在 panic 时按 BillingSession 的幂等规则退款再继续抛出。TestRelayPanicAfterReservationRefundsOnce 检查已预扣的钱包和令牌全部恢复，已结算与提交状态未知的请求保留原保护。 |
| [#4379](https://github.com/QuantumNous/new-api/issues/4379) | 通过CC调用GLM4.7-flash，涉及工具调用时出错 | 证据不足 | Claude 至 Chat 用工具 ID 关联结果，历史参数和扩展字段有往返测试。未提供 vLLM GLM4.7-flash 的原始工具帧，无法确定参数在哪里丢失。 |
| [#4370](https://github.com/QuantumNous/new-api/issues/4370) | 使用new-api代理阿里、火山方舟的模型时，强制返回 usage 导致多了一个 chunk，与上游返回的不一致 | 按决策实现 | 维护者选择 D。[当前接口](relay/compatible_handler.go) 默认返回用量，支持显式关闭，已修复同一条消息中的内容过滤。已接入调度策略，客户端明确传入的选项优先，见[第 9 条](#业务规则评审)。 |
| [#4367](https://github.com/QuantumNous/new-api/issues/4367) | Frontend Error on /setup Page: TypeError: Cannot read properties of undefined (reading 'length') | 已有处理 | setup-wizard 提供空串默认值，读取 setup-status 先判断 data，密码检查使用 schema。缺少旧压缩栈 sourcemap，验证当前向导。 |
| [#4364](https://github.com/QuantumNous/new-api/issues/4364) | 504超时错误 | 配置或预期 | 示例为外层代理的 HTML 504。原生同步 generateContent 没有可找回的任务 ID，网关无法从超时 HTML 推导异步任务。没有对可能已生成的图像做盲目重放。 |
| [#4352](https://github.com/QuantumNous/new-api/issues/4352) | 模型同步界面报错 | 未复现 | features/models/api.ts 的预览与应用共用 api 和 auth-session 的凭据与刷新机制，由服务端判断管理员身份。旧版 Cookie 截图不能复现新版登录态。 |
| [#4330](https://github.com/QuantumNous/new-api/issues/4330) | 使用 open router 渠道时，与open router 价格有出入 | 已有处理 | service/text_quota.go 对 OpenRouter 的 Claude 缓存读写单独结算，TestCalculateTextQuotaSummarySeparatesOpenRouterCacheReadFromPromptBilling 覆盖扣除缓存和分项计价。缺少上游原始数据无法核对截图。 |
| [#4317](https://github.com/QuantumNous/new-api/issues/4317) | OpenAI 兼容端点 /v1/chat/completions 静默丢弃 Claude output_config（task_budget 等参数） | 修复 | Chat 请求 DTO 保留 output_config.task_budget，转发时不丢参数。 |
| [#4281](https://github.com/QuantumNous/new-api/issues/4281) | Anthropic channel test defaults to /v1/chat/completions instead of /v1/messages | 修复 | Anthropic 渠道默认选 /v1/messages 并构造 ClaudeRequest，手选协议优先。 |
| [#4274](https://github.com/QuantumNous/new-api/issues/4274) | 并发请求数据库死锁报错 | 未复现 | 真实 MySQL 8.0.40 和 PostgreSQL 17.6 上同一用户与令牌的 4 个并发结算事务各执行 4 次，余额和用量精确对齐。缺少原部署的死锁图，未对提交结果未知的交易盲目重试。 |
| [#4252](https://github.com/QuantumNous/new-api/issues/4252) | Gemini 格式请求时，传入的视频链接会在 openrouter 渠道被错误映射为 image_url | 修复 | Gemini → OpenRouter 以 video_url 发送视频，图片维持 image_url。 |
| [#4148](https://github.com/QuantumNous/new-api/issues/4148) | 渠道设置里面分组过多会报错Error 1406 （22001）：Data too long for column 'group' at row | 修复 | 渠道分组列表扩到 2048 字符，旧列不足时显式拓宽。单个分组与能力表主键保持原定义。三库实测新建及 rc.53 升级后 1465 字符往返，旧分组和默认值保留。 |
| [#4139](https://github.com/QuantumNous/new-api/issues/4139) | 阿里百炼渠道异常响应无法重试其他渠道 | 修复 | Chat 首个事件为错误时在写出前返回，百炼 data_inspection_failed 归为 400，由统一请求策略决定，不把错误当作成功。限流为 429，服务故障为 502，已输出后不重复转发。 |
| [#4125](https://github.com/QuantumNous/new-api/issues/4125) | 查询视频生成任务的状态和结果失败 | 缓解 | 豆包插件通过 /api/v3/contents/generations/tasks 查询并保留 content.video_url，OpenAI video 完成态有可用来源时补 content 路径。未提供失败请求的网关 HTTP 状态，浏览器 Failed to fetch 的网络原因未确认。 |
| [#4121](https://github.com/QuantumNous/new-api/issues/4121) | /v1/videos/{task_id}/remix 路由Panic错误 | 修复 | ResolveOriginTask 按用户查原任务并初始化原渠道，remix 传递 GetUpstreamTaskID()，旧数据回退公开 ID。回归覆盖跨用户拒绝。 |
| [#4120](https://github.com/QuantumNous/new-api/issues/4120) | Remix时未使用上游真实ID | 修复 | ResolveOriginTask 按用户查原任务并初始化原渠道，remix 传递 GetUpstreamTaskID()，旧数据回退公开 ID。回归覆盖跨用户拒绝。 |
| [#4119](https://github.com/QuantumNous/new-api/issues/4119) | 调用 Gemini 提示倍率或价格未配置，但模型广场已配置且无法找到自用模式选项 | 已有处理 | 自用模式入口为运营设置的系统行为 SelfUseModeEnabled。广场展示不能修改生效价，模型名、映射和表达式需对齐。relay/helper/price_test.go 覆盖开关与缺价路径。 |
| [#4081](https://github.com/QuantumNous/new-api/issues/4081) | 阿里云百炼通过claude方式调用报错 | 缓解 | 百炼兼容 /apps/anthropic 与 /compatible-mode，避免请求路径重复。官方支持 Bearer，未更改认证头，报告中的 403 仍需确认账号与模型授权。 |
| [#3537](https://github.com/QuantumNous/new-api/issues/3537) | multi_to_single 模式下被自动禁用的 key 无法自动恢复 | 修复 | 定期检查和批量测试仅在开启自动启用后按索引单独探测自动禁用项，跳过手动禁用。事务内重读渠道、凭据、时间和禁用状态，恢复成功项和路由，失败项保持禁用，正常轮询不放宽。 |
| [#3513](https://github.com/QuantumNous/new-api/issues/3513) | 在渠道参数覆盖功能中配置删除Anthropic-Beta请求头，请求渠道服务器时依然带着此请求头 | 修复 | relay/common/override.go 记录显式删除，出站在适配器、插件和通配规则后应用。支持后续重新设置，换渠道清空。TestAnthropicBetaDeletionSurvivesAdaptorAndWildcard 和 AWS 回归验证。 |
| [#3389](https://github.com/QuantumNous/new-api/issues/3389) | Codex CLI 经 new-api 中转后 token / quota 消耗显著高于直连，疑似 prompt cache 未正确透传 | 已有处理 | TestPromptCacheKeyAndUsage 验证 Codex 请求保留 prompt_cache_key，JSON 与 SSE 的 8000 输入、7168 缓存命中、3 输出数量正确。实网命中率还取决于账号、前缀与上游缓存。 |
| [#3385](https://github.com/QuantumNous/new-api/issues/3385) | Gemini file_uri mode JSON field naming incorrect | 修复 | Gemini 接受 file_data、file_uri、mime_type 及驼峰形式，输出标准 JSON。 |
| [#3376](https://github.com/QuantumNous/new-api/issues/3376) | Playground 切换到 Claude/Opus 后会继续携带 Gemini 生图返回的 data:image;base64 上下文 | 修复 | formatMessageForAPI 仅将助手历史的 Markdown 内嵌 base64 图片替换为短占位符，保留展示和用户输入、远端 URL。message-streaming.test.ts 验证多个产物、思考段落和正文。 |
| [#3365](https://github.com/QuantumNous/new-api/issues/3365) | Gemini-compatible /v1beta/models returns incomplete metadata (supportedGenerationMethods=null) | 修复 | GET /v1beta/models 和 /:model 共用可见性、models/ 名称、生成/嵌入方法，未知可选数值省略，未实现 countTokens 不宣称支持。异组和受限模型单查 404。 |
| [#3352](https://github.com/QuantumNous/new-api/issues/3352) | wan 2.2 t2v served via vllm omni is not working. | 按决策实现 | 维护者选择 D，按渠道配置同步直返或网关转异步，并配置视频保存期限，见[第 12 条](#业务规则评审)。原报告中上游直接返回 data&#91;&#93;.b64_json，网关报 task_id is empty。2026-12-30 核对 [vLLM-Omni 主分支](https://github.com/vllm-project/vllm-omni/blob/main/vllm_omni/entrypoints/openai/api_server.py)，已提供异步 `/v1/videos` 和同步 `/v1/videos/sync`。未用实际部署联调。 |
| [#3346](https://github.com/QuantumNous/new-api/issues/3346) | MAX_REQUEST_BODY_MB 参数信息不一致 | 已有处理 | common/init.go 和 pkg/requestpatch/patch.go 一致为 128 MiB，当前 README 已无矛盾值，.env.example 补充默认值。 |
| [#3339](https://github.com/QuantumNous/new-api/issues/3339) | 接入AWS bedrock提示ValidationException: anthropic_version: Field required" | 修复 | relay/channel/aws/relay-aws.go 的 InvokeModel 透传补缺失 anthropic_version，保留已有版本、扩展参数和显式零。Mantle 接口仍移除 Bedrock 专用字段。 |
| [#3327](https://github.com/QuantumNous/new-api/issues/3327) | kimi-k2.5 get request url failed: unsupported relay mode: 0 | 修复 | relay/channel/baidu_v2 将转换后的 Claude Messages 路由到千帆 v2/chat/completions，TestQianfanConvertedMessagesUseChatURL 覆盖原先的 mode 0。 |
| [#3309](https://github.com/QuantumNous/new-api/issues/3309) | OpenAI 兼容渠道无法识别非标准位置的缓存读取和缓存创建信息 | 修复 | OpenAI 兼容渠道补充 usage.cached_tokens，拒绝超过输入总数的值，标准字段含显式 0 优先。Qwen 的 cache_creation_input_tokens 已由 InputTokenDetails 解析。 |
| [#3306](https://github.com/QuantumNous/new-api/issues/3306) | 充值bug -美元和软妹的充值计算 | 配置或预期 | topUpQuantity.paymentTerms 按支付单价、充值组倍率及预设折扣计算实付，展示汇率单独换算。已同步预览与结算修复，保留支付单价独立于显示汇率的业务规则，另见 #3199、#3206。 |
| [#3302](https://github.com/QuantumNous/new-api/issues/3302) | 单实例部署，令牌偶发性401，该令牌状态不可用 | 未复现 | model/token.go 的 ValidateUserToken 只读取启用状态、有效期和令牌余额，不会因网关请求修改启用状态。仅用户余额充足不能确定当时令牌状态。 |
| [#3298](https://github.com/QuantumNous/new-api/issues/3298) | 渠道自动测试硬编码为非流式，导致强制流式的渠道（如部分 Codex/Azure 接口）测试失败并无法自动启用/重试 | 修复 | Codex 自动流式，其他渠道只在明确要求流式的 HTTP 400 后重试一次，普通 400 不重试。TestChannelHealthRecoversOnlySuccessfulAutomaticKeys 验证两条路径。 |
| [#3260](https://github.com/QuantumNous/new-api/issues/3260) | 任务日志的视频预览 0.11.2版本正常 更新至0.11.4后无法预览 | 修复 | controller/task.go、video_proxy.go 优先已有可用结果，旧任务仅在缺地址或指回自身时从明确的 video_url 字段恢复。回归覆盖制品、视频、本人、异主和已丢弃。 |
| [#3206](https://github.com/QuantumNous/new-api/issues/3206) | 系统改为人民币显示后，订阅套餐实际支付金额会除以系统汇率 | 按决策实现 | [易支付下单](controller/subscription_payment_epay.go) 使用人民币报价。列表按系统币种显示，用户结算时选择支付币种，服务端换算并核验实收，详见[业务规则评审](#业务规则评审)。 |
| [#3200](https://github.com/QuantumNous/new-api/issues/3200) | Stripe订阅报错400 | 修复 | Stripe 订阅模式不再传仅适用于 payment 的 customer_creation，SDK 请求表单已有回归测试。实际还需使用周期 Price。 |
| [#3199](https://github.com/QuantumNous/new-api/issues/3199) | 订阅套餐支付金额没有乘以系统汇率 | 按决策实现 | 维护者选择 C。套餐独立设置人民币或美元定价，跨币种支付时按渠道结算币种换算，详见[业务规则评审](#业务规则评审)。 |
| [#3191](https://github.com/QuantumNous/new-api/issues/3191) | audio_handler相关请求未实现参数覆盖 | 修复 | relay/audio_handler.go 在转换后对 TTS JSON 应用参数覆盖，按实际 response_format、stream_format 处理回包。TestSpeechOverrideControlsWireFormatAndUsage 验证最终音色、PCM 时长、余额和令牌扣减。 |
| [#3173](https://github.com/QuantumNous/new-api/issues/3173) | 模型广场的供应商识别不准 | 已有处理 | model/pricing_default.go 忽略大小写匹配名称中间的 Claude、Kimi，已补真实展示结果和优先使用自定义供应商的回归用例。 |
| [#3149](https://github.com/QuantumNous/new-api/issues/3149) | Claude请求路径不一致造成计费结果不一致 | 已有处理 | Claude 原生用量按 5m 和 1h 拆分，BuildTieredTokenParams 与 calculateTextQuotaSummary 均区分长缓存。只有上游未拆分的剩余量落入短期。未获两种请求的同源回执。 |
| [#3144](https://github.com/QuantumNous/new-api/issues/3144) | 操练场 开启 自定义请求体模式 ，deepseek-v3.1-terminal 开启思考模式会胡说八道 | 未复现 | 当前操练场流式与非流式均经 buildChatCompletionPayload，接收阶段分离 reasoning 和配对 think 标签，已不提供旧自定义请求体模式。孤立闭标签无可靠边界，不猜测删除普通正文。 |
| [#3126](https://github.com/QuantumNous/new-api/issues/3126) | 无法发送邮箱验证码 | 证据不足 | router/auth_email_test.go 覆盖注册开关、密码注册、邮箱验证、挑战和投递。绑定可用不代表注册已开启。没有当时的响应与投递记录，不能确认原站原因。 |
| [#3110](https://github.com/QuantumNous/new-api/issues/3110) | 可能因缓存读取导致计费异常 | 修复 | OpenRouter 的 Claude 路径扣除缓存后输入下限为零，其他路径已有计价下限。未从截图确认当时供应商字段。 |
| [#3109](https://github.com/QuantumNous/new-api/issues/3109) | MiniMax额度更新不支持 | 按决策实现 | 维护者选择 C，支持手动查询、定时查询与低余额通知，见[第 13 条](#业务规则评审)。[中国站](https://platform.minimaxi.com/docs/api-reference/admin/account/balance)和[国际站](https://platform.minimax.io/docs/api-reference/admin/account/balance)的 `GET /v1/admin/balance` 查询所属空间的按量付费余额，需独立 Admin Key。[管理接口说明](https://platform.minimaxi.com/docs/api-reference/admin/overview)还列出普通 API Key 管理功能，未确认能将该密钥限制为只读余额。 |
| [#2919](https://github.com/QuantumNous/new-api/issues/2919) | 订阅功能显示价格与支付价格不符 | 修复 | 套餐卡片、订单确认、管理列表和绑定页统一显示渠道原价，移除强制美元符号，单列余额所需额度。支付币种由各网关决定，未改历史金额和入账基准。 |
| [#2830](https://github.com/QuantumNous/new-api/issues/2830) | /v1/videos 接口报错 | 配置或预期 | router/task-plugin-protocol-router.go 注册 POST /v1/videos，Sora buildSubmitRequest 指向上游 /v1/videos，fail_to_fetch_task 由上游非 2xx 产生。需核对上游根地址及是否支持异步视频。 |
| [#2828](https://github.com/QuantumNous/new-api/issues/2828) | 字节模型使用豆包视频渠道无法自动禁用 | 已有处理 | controller/relay.go 以非本地任务错误进入 processChannelError 和 decideTaskRetry。TestTaskErrorAdaptationAndRetryPolicy 覆盖上游 403 进入停用判断且可重试，拒绝本地额度 403 不停用。 |
| [#2650](https://github.com/QuantumNous/new-api/issues/2650) | creem支付设置的webhook | 修复 | Creem 回调独立于钱包商品清单，保留合规确认、API Key 及签名密钥要求。订阅支付单独开关，测试模式仍要求有效签名。TestCreemWebhookForSubscriptionOnlySite 覆盖 403、401 与重复送达只开通一次。日志去除签名、正文及支付链接。 |
| [#2594](https://github.com/QuantumNous/new-api/issues/2594) | OpenRouter渠道接入gpt-5.1 gpt-5.2模型没有流式输出 | 未复现 | OpenRouter 走兼容转发，当前没有对 5.1、5.2 强制合并流。缺少供应商原始响应头和分帧数据，已消除本地一帧转发延迟。 |
| [#2443](https://github.com/QuantumNous/new-api/issues/2443) | doubao-embedding 不支持 （多模态向量模型） | 修复 | relay/channel/volcengine 为 embedding-vision 和结构化输入选多模态路由，保留图文，单条文本转 typed part，混用格式返回 400，单向量还原为 OpenAI 列表。 |
| [#2400](https://github.com/QuantumNous/new-api/issues/2400) | 渠道接入 Sglang 部署的deepseek v3.1 模型无法启用思考模式 | 配置或预期 | TestSGLangReasoningOverrides 复核 chat_template_kwargs.thinking 与 separate_reasoning。第二项应写 mode 而非 model，keep_origin 保留用户显式 false。 |
| [#1618](https://github.com/QuantumNous/new-api/issues/1618) | 接入claude code会报错 | 证据不足 | 仅客户端 JS filter 异常，缺输入、上游格式及终态。已验证流式工具、空响应和正常结束，无法归因。 |
| [#994](https://github.com/QuantumNous/new-api/issues/994) | 将 OIDC 服务发现移动到后端 | 修复 | 内置 OIDC 复用 root 专用的 discoverOIDCEndpoints，按服务端出站策略获取，不再依赖跨域访问。缺少必要端点时不覆盖旧配置。 |
| [#792](https://github.com/QuantumNous/new-api/issues/792) | 请教think2Content的问题 | 修复 | OpenaiHandler 非流式也遵守 ThinkingToContent。多候选、结构化消息、强制格式和原始扩展字段均验证，先计算用量再改展示。 |
| [#767](https://github.com/QuantumNous/new-api/issues/767) | Balance unit is incorrect for Chinese providers, such as DeepSeek and SiliconFlow | 修复 | controller/channel-billing.go 使用硅基流动渠道实际地址，兼容字符串及数字金额，按币种换算。未标币种的国内官方地址按人民币，其他代理保留原美元口径。解析失败不覆盖旧余额。 |

## 近期关闭

| Issue | 主题 | 本地结论 | 核对依据与边界 |
| --- | --- | --- | --- |
| [#8823](https://github.com/QuantumNous/new-api/issues/8823) | Codex channel: /v1/chat/completions fails with "invalid character 'e' looking for beginning of value" when co… | 修复 | relay/chat_completions_via_responses.go 对缺失类型头、text/plain 做有界前缀识别，兼容 event、data、注释并保留原始字节和关闭语义。覆盖短 JSON。 |
| [#8778](https://github.com/QuantumNous/new-api/issues/8778) | Gemini 非流式响应：MAX_TOKENS 截断且带有工具调用时，结束原因被改成 tool_calls（流式正确） | 上游修复 | cc37ebce7 保留 Gemini、Ollama 工具响应的截断原因，长度上限优先于正常工具结束。 |
| [#8763](https://github.com/QuantumNous/new-api/issues/8763) | 用户管理页面的订阅管理表格无法纵向滚动 | 上游修复 | 7a6baa0cb 用户订阅抽屉中的表格禁止被 flex 压缩，保留滚动区域。 |
| [#8748](https://github.com/QuantumNous/new-api/issues/8748) | new-api新版本与大多数CDN系统不兼容 | 上游修复 | [PR #8844](https://github.com/QuantumNous/new-api/pull/8844) 已适配。控制台 4 个 PATCH 和 30 个 DELETE 操作均有 POST 调用，包括[保存模型定价](web/src/features/model-pricing/api.ts)。[路由回归](router/access_token_scope_test.go) 已验证新旧接口使用相同处理器和权限规则，并覆盖身份复核、定价版本冲突及审计。未接入真实 CDN，部署注意事项见[升级影响](#升级影响)。 |
| [#8604](https://github.com/QuantumNous/new-api/issues/8604) | 阿里任务插件无法把上游模型 ID 与声明名不同的模型送上路由（映射后在 /v1/images 被 400 拒绝） | 上游修复 | 1ed507031 阿里图片任务按声明名匹配后转发映射 ID，避免落入不支持图片的普通适配器。 |
| [#8507](https://github.com/QuantumNous/new-api/issues/8507) | 普通 OpenAI Responses 将 open_page 算作付费搜索，回执 1 次实际扣 3 次 | 上游修复 | 97eef98d8、bce0802e6 优先使用 Responses 的 tool_usage 搜索回执，JSON 和 SSE 共用统计，避免把打开页面重复计费。 |
| [#8489](https://github.com/QuantumNous/new-api/issues/8489) | 管理员补单 Creem 订单,额度被多乘 QuotaPerUnit | 上游修复 | cfa2d8fc3 使 Creem 手工补单与回调共用 TopUp.creditedQuota，旧 Amount 已是额度，不二次换算。 |
| [#8361](https://github.com/QuantumNous/new-api/issues/8361) | Advanced-custom channel with a /v1/videos route never reports the openai-video endpoint type | 上游修复 | c45110eb2 的行为已由本地实现覆盖。匹配的 /v1/videos 路由返回 openai-video，保留模型过滤，新增上游端点回归通过。 |
| [#8141](https://github.com/QuantumNous/new-api/issues/8141) | New API转发Gemini多模态请求时，客户原始请求传入的MIME Type是audio/xxx，但是MIME Type被重复添加前缀，导致Gemini无法识别该音频类型。 | 上游修复 | 1a9a215e7 为 Gemini 输入音频保留完整 MIME 类型，避免 audio/audio 前缀。 |
| [#8023](https://github.com/QuantumNous/new-api/issues/8023) | 旧按次模式下用量带音频 token 的请求结算为 0（PostAudioConsumeQuota 没有传 ModelPrice） | 上游修复 | eacc5ef50 音频按次结算传递 ModelPrice，保留本地用户组折扣、钱包和表达式结算。 |
| [#7657](https://github.com/QuantumNous/new-api/issues/7657) | 容器正常重启时未排空在途结算和批量记账，重启后可能留下账目缺口 | 上游修复 | 8f7a9d3f3、3ed5604e3 在关闭时等待在途处理并排空批量记账，保留本地提交后升组钩子。 |
| [#7283](https://github.com/QuantumNous/new-api/issues/7283) | Gemini 渠道 :countTokens 被当作 generateContent 执行：无 totalTokens、延迟 24-44s、且按生成计费 | 已有处理 | router/relay-router.go 单独拦截 :countTokens 并返回 404，不会触发生成。当前未实现独立计数代理。 |
| [#6745](https://github.com/QuantumNous/new-api/issues/6745) | CC Switch dialog model list not filtered by API key's group | 修复 | CC Switch 与密钥抽屉共用 getApiKeyModels，按计价组、Auto 或本地 default_group 请求模型，导出时再与白名单取交集。查询缓存键不含密钥明文。 |
| [#6650](https://github.com/QuantumNous/new-api/issues/6650) | 「选择同步渠道」打开弹窗时页面卡死 | 缓解 | 来源列表原已记忆化并分页，消除 ChannelSelectorDialog 依赖数组变化时反复回写选择的副作用，仅在关闭时丢弃草稿，搜索后仍能提交已选项。pricing-sync.test.tsx 验证打开、筛选和确认。未模拟原站规模。 |
| [#6293](https://github.com/QuantumNous/new-api/issues/6293) | fix: make channel tests honor the Responses compatibility policy | 已有处理 | TestChannelAutoEndpointResponsesPolicy 实测自动 Chat 遵守 Responses 策略，手动选协议、透传和非匹配渠道不受影响。 |
| [#6241](https://github.com/QuantumNous/new-api/issues/6241) | 渠道列表按非唯一字段排序时分页结果可能重复或遗漏 | 已有处理 | model/channel.go 的 ChannelSortOptions.Apply 默认和指定列排序均追加唯一 id 降序，空优先级统一按 0。 |
| [#5982](https://github.com/QuantumNous/new-api/issues/5982) | Claude Messages → OpenAI Compatible 转换保留纯文本 content 数组及 cache_control，导致严格上游返回 400 | 修复 | Claude → OpenAI 兼容渠道仅合并纯文本块，保留含媒体或缓存元数据的数组。 |
| [#5556](https://github.com/QuantumNous/new-api/issues/5556) | 退款链路，改金额与改状态的数据库事务不一致会导致重复退款问题 | 已有处理 | RefundSubscriptionPreConsume 在同一事务中更新订阅使用量和预扣状态，TestRefundSubscriptionPreConsumeDatabaseMatrix 注入失败并验证并发幂等。 |
| [#4168](https://github.com/QuantumNous/new-api/issues/4168) | stream 失败（client_gone/timeout）且 completion_tokens=0 时仍按 prompt_tokens 扣费 | 上游修复 | service/billing.go 在渠道开启 NoChargeEmptyFailure 时对确实无产出的上游超时或中断按零结算。客户端主动断连不等于上游未生成，保持原收费政策。 |
| [#2775](https://github.com/QuantumNous/new-api/issues/2775) | 关于个人token权限的bug | 证据不足 | model/log.go 的 sumUsedQuota 按筛选范围查日志库，RPM 和 TPM 查最近一分钟消费记录。未提供多实例相同时刻、权限、日志库及过滤参数的比对数据。 |
| [#2614](https://github.com/QuantumNous/new-api/issues/2614) | MiniMax渠道配置有问题 | 缓解 | VendorAPIBase 归一 DeepSeek、MiniMax 和百炼的 Anthropic SDK 前缀。TestVendorAnthropicAndModelListPaths 验证转发与模型列表，显式代理仍用所填主机，未用商业凭据联调。 |
| [#2049](https://github.com/QuantumNous/new-api/issues/2049) | 频繁遇到Azure渠道卡住大约半小时不能使用，半小时后恢复 | 证据不足 | 报告仅有偶发半小时停顿。当前 HTTP 响应头默认超时 1800 秒，补充响应体超时和取消，缺少 Azure 请求阶段记录。 |
| [#97](https://github.com/QuantumNous/new-api/issues/97) | 删除用户后，该用户令牌依然在数据库中 | 已有处理 | User.HardDelete 在同一事务内通过 deleteUserAuthenticationData 无范围删除用户令牌，并在提交后失效缓存。 |

## 关联历史

| Issue | 主题 | 关联主问题 | 本地结论 | 核对依据与边界 |
| --- | --- | --- | --- | --- |
| [#8234](https://github.com/QuantumNous/new-api/issues/8234) | 编辑用户时分组框只列出 GroupRatio 中的分组，无法设置只在分组规则中定义的用户分组 | #8238（补充） | 已有处理 | #8238 的历史同报，本地管理页从独立用户分组配置取值。 |
| [#8022](https://github.com/QuantumNous/new-api/issues/8022) | 旧按次模式下用量带音频 token 的请求结算为 0（PostAudioConsumeQuota 没有传 ModelPrice） | #8023（补充） | 上游修复 | #8023 的同一按次音频费用问题，已移植 eacc5ef50。 |
| [#8012](https://github.com/QuantumNous/new-api/issues/8012) | 即梦图片响应未按实际 URL/base64 载荷数更新计费数量 | #8014（补充） | 上游修复 | #8013、#8014 的前一版报告，已移植按实际交付计费的 b373c5fee。 |
| [#8011](https://github.com/QuantumNous/new-api/issues/8011) | Imagen 响应产物数与请求数不同时，按张计费数量仍沿用请求 n | #8013（补充） | 上游修复 | #8013、#8014 的前一版报告，已移植按实际交付计费的 b373c5fee。 |
| [#7889](https://github.com/QuantumNous/new-api/issues/7889) | rc.45：重复工具完成事件在终态前断连时导致 Search/Fetch 多计次数 | #8507（补充） | 已有处理 | service/responses_usage.go 的 identify 按调用 ID 与 output_index 去重，TestResponsesToolCallIdentity 覆盖终态前中断重复完成事件。 |
| [#7694](https://github.com/QuantumNous/new-api/issues/7694) | gpt-6.1-sol 未将 max_tokens 转换为 max_completion_tokens，渠道测试返回 400 | #7939（补充） | 已有处理 | GetOpenAIChatCapabilities 支持 GPT-6 系列的 max_completion_tokens。另见 #7939 的 Bedrock 名称。 |
| [#7548](https://github.com/QuantumNous/new-api/issues/7548) | Claude Messages 缺少 server_tool_use.id 时，Responses 转换 panic、断流且失败仍计费 | #7549（补充） | 上游修复 | ClaudeResponsesStreamHandler 区分真实错误、写失败和未交付内容，失败后不重试已开始的流。TestClaudeStreamErrorRetriesOnlyBeforeTheClientGotEvents 覆盖无 ID、无输出返错和无 panic。 |
| [#7407](https://github.com/QuantumNous/new-api/issues/7407) | Claude tool_result 内嵌图片在转换为 OpenAI Chat 格式时被序列化为 Base64 纯文本，导致上游视觉失效且产生数十万文本 Token | #8170 | 已有处理 | claudeToolResultToChat 区分图片和文本，TestClaudeMessagesRequestToOpenAIChatToolResultContent 及并行工具结果测试覆盖嵌套图片。 |
| [#7307](https://github.com/QuantumNous/new-api/issues/7307) | Claude→OpenAI conversion passes mid-conversation system messages through, breaking strict upstreams | #7454 | 保留现状 | 维护者选择 A。[当前转换](relaykit/relayconvert/internal/claude_messages/to_oai_chat_req.go) 保留历史消息原角色和顺序。部分 [Claude 模型](https://platform.claude.com/docs/en/build-with-claude/mid-conversation-system-messages#limitations) 支持中途系统指令，但有位置限制。[千问 Chat 接口](https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-chat-completions) 说明系统消息一般放在首位。报告缺少完整脱敏请求与错误体，未能确认具体版本和拒收原因。[上游回复](https://github.com/QuantumNous/new-api/issues/7307#issuecomment-5620442377) 建议使用参数覆盖、原生端点或联系供应商。 |
| [#6649](https://github.com/QuantumNous/new-api/issues/6649) | stream_status.end_reason shows "client_gone" for streams that completed normally (SSE scanner race) | #7059 | 已有处理 | StreamScannerHandler 收到 &#91;DONE&#93; 即记录结束。回调已交付协议终态且没有错误时，等待协程结束后可校正并发取消。裸 EOF、下游写失败不假定成功。 |
| [#6615](https://github.com/QuantumNous/new-api/issues/6615) | fix: Messages→Chat 转换丢弃带 tool_calls 的 assistant 文本内容 | #8049 | 已有处理 | TestClaudeMessagesToOpenAIChatPreservesAssistantTextWithToolCalls 覆盖文本和工具共存，纯工具场景另测空内容。见 #8092 第 14 项。 |
| [#6602](https://github.com/QuantumNous/new-api/issues/6602) | fix: Gemini→Chat 转换 tool_call_id 配对失败 | #7454 | 已有处理 | gemini_chat/to_oai_chat_req.go 的 callHistory.add 和 match 在跨轮次的函数调用与响应之间配对，不再用当前数组长度生成响应 ID。 |
| [#6353](https://github.com/QuantumNous/new-api/issues/6353) | Claude 上游返回 billing_usage 时缓存写入 Token 漏计，缓存写入完全未计费 | #7777 | 已有处理 | relaykit/dto/billing_usage.go 保留 Claude 写入总量，BuildTieredTokenParams 按已知长档和剩余量分开计费。TestBuildTieredTokenParams_ClaudeUnsplitCacheWrites 覆盖只给总量和部分拆档，另见 #7777。 |
| [#6212](https://github.com/QuantumNous/new-api/issues/6212) | Streaming 模式下 prompt_tokens 比 non-streaming 多 400-1000，导致上游隐式缓存 0% 命中 | #7148、#7290 | 证据不足 | 缓存标记与请求转换已有 request_cache_test.go 及 #3389 覆盖。缺同账号、同上下文的两份实际上行报文和用量对照，无法复核火山方舟流式命中差异。 |
| [#6159](https://github.com/QuantumNous/new-api/issues/6159) | rc.21 流式 /v1/responses 大输入上下文下内存升至4GB，短输出结束后仍维持高位 | #8203 | 缓解 | #8203 释放已关闭内存请求体的引用。大型上下文在途时仍有解码和转换开销，未复现原 Windows 负载的 4 GB 常驻，不把内存回收时机当作泄漏结论。 |
| [#6078](https://github.com/QuantumNous/new-api/issues/6078) | 渠道优先级有问，开启自动封禁和调整优先级渠道5小时限制无法自动切换可用渠道 | #6095 | 缓解 | #6095 修正降级顺序。故障转移仍取决于 OpenCode 的状态码、重试规则和会话模式，未用真实账号耗尽五小时配额，未默认自动禁用共享渠道。 |
| [#6058](https://github.com/QuantumNous/new-api/issues/6058) | 新版 UI：额度展示类型为 CNY 时，模型定价编辑器仍固定显示 USD | #8217 | 已有处理 | web/src/features/model-pricing/currency.ts 支持站点 CNY/CUSTOM 显示和金额换算，定价存储基准仍为 USD。另修复 #8217 的重启覆盖问题。 |
| [#6016](https://github.com/QuantumNous/new-api/issues/6016) | 新版本Codex 修改了报文HTTP头字段名称，导致缓存命中率非常低 | #6075 | 已有处理 | setting/operation_setting/channel_affinity_setting.go 的 Codex 默认头模板同时保留 Session_id 和 Session-Id。已保存的旧自定义模板需检查两种字段。 |
| [#5986](https://github.com/QuantumNous/new-api/issues/5986) | 新版前端分组倍率 Ratio 输入 0.0 会立即变成 0，导致难以输入 0.05 | #8034 | 已有处理 | group-ratio-visual-editor.tsx 的基础倍率在编辑中保留字符串，保存时校验并转为数字，允许逐字输入 0.05。与 #8034 的旧配置解析问题不同。 |
| [#5815](https://github.com/QuantumNous/new-api/issues/5815) | 内存模式下失败请求会误占用成功请求限流额度 | #6050 | 已有处理 | middleware/model-rate-limit.go 对成功次数先预留，失败释放。TestModelRateLimitStreamFailuresDoNotConsumeSuccessLimit 覆盖中断和正常完成。 |
| [#5756](https://github.com/QuantumNous/new-api/issues/5756) | Claude 渠道动态计费（tiered_expr）缓存写入 token 不计费（上游返回旧格式时 cc 被覆盖为 0） | #7777 | 已有处理 | relaykit/dto/billing_usage.go 保留 Claude 写入总量，BuildTieredTokenParams 按已知长档和剩余量分开计费。TestBuildTieredTokenParams_ClaudeUnsplitCacheWrites 覆盖只给总量和部分拆档，另见 #7777。 |
| [#5707](https://github.com/QuantumNous/new-api/issues/5707) | 流式转发 goroutine 异常退出不完整时可能复用 gin.Context 写入后续请求，存在串包风险 | #5828 | 已有处理 | StreamScannerHandler 清理时先取消、关闭 body，再 wg.Wait 等待读取、写入及保活退出，之后才归还请求上下文。 |
| [#5690](https://github.com/QuantumNous/new-api/issues/5690) | 配额扣减存在 TOCTOU 竞态 + 异步非原子写入，高并发下可无限透支 | #7657 | 缓解 | model/quota_reserve_test.go 已覆盖无 Redis、批量扣减及持久化失败补偿。#8368 另对普通钱包的明确输出上限预留。信任额度、无上限请求及预估外费用仍可能超出预留。 |
| [#5483](https://github.com/QuantumNous/new-api/issues/5483) | Claude Messages streaming conversion emits non-contiguous content_block indices (multi-block / tool_use), cra… | #5530、#7549 | 上游修复 | 4ad62ad84 及 TestClaudeStreamingMixedToolCalls 覆盖 Chat → Claude 混合工具与文本的连续内容块、开始与结束次序。 |
| [#5367](https://github.com/QuantumNous/new-api/issues/5367) | Streaming response tail is parsed as JSON without stripping data: prefix (v0.13.3) | #6075 | 已有处理 | relay/helper/stream_scanner.go 在分发前 CutPrefix 去掉 data: 并过滤空帧。#6075 另处理非标准响应头。TestChatPartialUsageSettlement 同测正常尾帧及意外 EOF。 |
| [#4858](https://github.com/QuantumNous/new-api/issues/4858) | 新版 UI “更新 API 密钥”页面中，停留一段时间比如1小时后点击“保存更改”无任何响应。 | #8034 | 证据不足 | 密钥编辑弹窗打开后用 Playwright 将浏览器时钟推进 61 分钟，保存和刷新均成功，数据库值一致。网关时钟未变，无法替代真实的长时间休眠和会话过期。报告未给失败请求或校验结果，不能归因于 #8034。 |
| [#4844](https://github.com/QuantumNous/new-api/issues/4844) | 后台计费与支付已经设置为人民币，但是模型定价那里的价格仍然是美元，无法修改 | #8217 | 已有处理 | web/src/features/model-pricing/currency.ts 支持站点 CNY/CUSTOM 显示和金额换算，定价存储基准仍为 USD。另修复 #8217 的重启覆盖问题。 |
| [#4834](https://github.com/QuantumNous/new-api/issues/4834) | apiKey设置可用模型为指定模型时，使用获取视频生成任务状态接口查询任务会报错："This token has no access to model" | #4125 | 已有处理 | middleware/distributor.go 的视频 GET 从原任务取模型，按原模型检查令牌限制。 |
| [#4549](https://github.com/QuantumNous/new-api/issues/4549) | : default 前端绑定邮箱请求方法与后端路由不一致 | #5485 | 已有处理 | web/src/features/profile/api.ts 和 router/api-router.go 的邮箱绑定 start、resend、确认均使用 POST，旧 GET 不再使用。 |
| [#4474](https://github.com/QuantumNous/new-api/issues/4474) | gpt-image-2的output token计费有严重bug | #6470 | 未复现 | relay/channel/openai/relay_image.go 优先使用实际 output_tokens，转发和结算分开。TestImageCacheUsageAcrossResponseFormats 覆盖真实用量映射。缺同一请求上游原始响应，不能用宽高逆推并覆盖用量。 |
| [#4408](https://github.com/QuantumNous/new-api/issues/4408) | thinking is enabled but reasoning_content is missing in assistant tool call message at index 108 | #4543 | 证据不足 | 原报告是 Claude 原生协议转 GLM，缺原始工具历史和可用思考块。#4543 仅对目标 DeepSeek 的 Chat 转换回传相应内容。未将推理或签名跨供应商复用。 |
| [#4395](https://github.com/QuantumNous/new-api/issues/4395) | /v1/messages 格式请求 OpenAI Compatible 上游返回的usage | #7290 | 已有处理 | Chat 转 Claude 的 input_tokens 扣除缓存读写并限制下界，TestBuildClaudeUsageFromOpenAICacheWriteUsage 同时核对分项与原账单。#7290 汇总日志口径与客户端协议不同。 |
| [#3533](https://github.com/QuantumNous/new-api/issues/3533) | Jimeng video task polling uses wrong req_key / empty aspect_ratio causes task failure in v0.11.9 | #8014 | 已有处理 | plugins/tasks/jimeng/plugin.js 用提交结果的 state.req_key 构造轮询请求，跳过空 aspect_ratio，按有效比例写入。与 #8014 的图片计数独立。 |
| [#3511](https://github.com/QuantumNous/new-api/issues/3511) | Claude 原生格式流式输出中断时 prompt_tokens 计费为 0 | #7148 | 已有处理 | completeClaudeStreamUsage 仅补缺失输入，保留 message_start 中的缓存和输入，未完成工具计入估算。TestClaudeStreamFinalUsageEstimatesOnlyUncountedUsage 覆盖。 |
| [#3414](https://github.com/QuantumNous/new-api/issues/3414) | Codex/Claude 的 stale channel affinity 指向失效渠道时会阻断正常 fallback | #4541 | 配置或预期 | service/channel_select.go 排除不可用渠道，默认清除旧绑定。prefer 模式继续选路，strict 或旧规则 SkipRetryOnFailure 仍会停止。TestSessionRulesInheritOrOverrideGlobalDefault 覆盖两种语义。 |
| [#3317](https://github.com/QuantumNous/new-api/issues/3317) | Codex free 账号额度窗口判断错误，每周用量被错误显示到 5 小时窗口 | #3389 | 已有处理 | codex-usage-dialog.tsx 按 limit_window_seconds 区分窗口，free 只有主窗口时归到周额度。与 #3389 的缓存统计分开。 |
| [#3314](https://github.com/QuantumNous/new-api/issues/3314) | 搜索接口限流参数硬编码，无法通过配置调整，高并发场景下 429 频繁 | #6050 | 已有处理 | common/init.go 通过 SEARCH_RATE_LIMIT_ENABLE、SEARCH_RATE_LIMIT、SEARCH_RATE_LIMIT_DURATION 配置，router/api-router.go 对令牌和本人日志搜索使用 SearchRateLimit。 |
| [#3089](https://github.com/QuantumNous/new-api/issues/3089) | 查询 key 使用详情提示 查询令牌信息失败，429 Too Many Requests | #6050 | 配置或预期 | /api/usage/token/ 使用 CriticalRateLimit，默认 20 次/1200 秒，独立于 GLOBAL_API_RATE_LIMIT_ENABLE。核对 CRITICAL_RATE_LIMIT 及 CRITICAL_RATE_LIMIT_DURATION 和查询频率。 |
| [#2841](https://github.com/QuantumNous/new-api/issues/2841) | redisRateLimiter 高并发下存在竞态条件导致限流失效 | #6050 | 已有处理 | middleware/rate-limit.go 的 redisFixedWindowTake 使用 Lua 原子计数和过期。TestRedisFixedWindowIsAtomicUnderConcurrency 覆盖并发，另测边界及缺失 TTL。 |
| [#2484](https://github.com/QuantumNous/new-api/issues/2484) | 请求claude模型时遇到400错误 | #8149 | 缓解 | #8149 修复错误类型显示为 &lt;nil&gt;。上游偶发 text 必填错误缺少可定位的输入块，不能确认其请求根因。 |
| [#1898](https://github.com/QuantumNous/new-api/issues/1898) | 充值折扣在 Stripe 上不应用 | #6476 | 上游修复 | ba83a025c、11976406b 统一 Stripe 预览与 Checkout 折扣、购买单位和最小币种精度，TestStripeCheckoutQuote 验证结算和历史快照。 |
| [#1551](https://github.com/QuantumNous/new-api/issues/1551) | 【重大问题】新用户注册，邮箱验证，发送验证码成功后没有延时策略，可以无限一直点击发送验证码。 | #5485 | 修复 | 注册页有重发倒计时，新增按归一收件地址的服务端限流，保留 IP 限制，见 #4807。TestEmailRateLimitSharesRecipientBudgetAcrossIPs 覆盖。 |
| [#1428](https://github.com/QuantumNous/new-api/issues/1428) | anthropic /v1/messages 流式不会返回结束 | #4697 | 已有处理 | 当前 Claude 终态回归覆盖普通文本、工具及 usage 帧混合的正常关闭，异常 EOF 不伪造完成。 |
| [#1397](https://github.com/QuantumNous/new-api/issues/1397) | latest镜像 注册无邮箱验证码输入框 | #5485 | 已有处理 | sign-up-form.tsx 读取 email_verification，按开关渲染和校验验证码输入框并提交 verification_code。 |
| [#1347](https://github.com/QuantumNous/new-api/issues/1347) | 无法使用腾讯邮箱推送服务 | #5485 | 外部 | 服务器返回 SMTP 554，需发件域、信封发件人和供应商投递记录确认。common/email_test.go 覆盖 TLS 和认证协商，未接入腾讯云或真实发信。 |
| [#1280](https://github.com/QuantumNous/new-api/issues/1280) | gemini 格式，不支持模型列表 | #7283 | 已有处理 | router/relay-router.go 注册 GET /v1beta/models，另有 GET /v1beta/openai/models。单模型详情由本轮处理，countTokens 是独立操作。 |
| [#971](https://github.com/QuantumNous/new-api/issues/971) | 流式输出SSE保活似乎没有生效 | #6981 | 缓解 | TestStreamScannerHandler_PingSentDuringSlowUpstream 验证允许保活时的心跳，禁用另测。#6981 处理上游注释。实际 524 还取决于反代缓冲、首包与外部超时。 |
| [#741](https://github.com/QuantumNous/new-api/issues/741) | 用户绑定邮箱报错 id为空 | #5485 | 已有处理 | 绑定按已登录会话和 flow_token 确定账号。TestSecurityAccountEmailConfirmationAndAudit、TestSecurityAccountEmailRejectsChangedAuthorization 覆盖确认及会话授权变化。 |
| [#688](https://github.com/QuantumNous/new-api/issues/688) | 绑定邮箱提示ID为空 | #5485 | 已有处理 | 绑定按已登录会话和 flow_token 确定账号。TestSecurityAccountEmailConfirmationAndAudit、TestSecurityAccountEmailRejectsChangedAuthorization 覆盖确认及会话授权变化。 |
| [#583](https://github.com/QuantumNous/new-api/issues/583) | 无法使用邮箱验证注册，收不到验证码 | #5485 | 配置或预期 | common/email.go 支持 465 隐式 TLS 及显式 STARTTLS，测试覆盖两者。实际投递需匹配 SMTP 凭据、端口和发件域，未连接用户邮箱。 |
| [#181](https://github.com/QuantumNous/new-api/issues/181) | 邮箱验证出错 | #5485 | 证据不足 | 旧报告仅附截图，缺错误文本和投递状态。已测本轮验证码签发、验证、过期、重发和重复消费，无法据此确认旧故障根因。 |
