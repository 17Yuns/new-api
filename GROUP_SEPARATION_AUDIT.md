# User Group & Pricing Group Separation — Implementation Audit Document

> **Purpose:** Post-implementation engineering & billing audit specification for independent review (e.g., Codex).
> **Scope:** Full architectural decoupling of **User Groups (用户分组 / membership tiers)** from **Pricing Groups (定价分组 / channel & model routing pools)** across the Go backend, React/TypeScript frontend, and all 7 frontend locales.

---

## 1. Executive Summary

### Problem Being Solved
Previously, `new-api` overloaded a single group namespace (`GroupRatio`, `UserUsableGroups`, `TopupGroupRatio`, `/api/group/`) to represent both:
1. A user's **membership tier** (`users.group`, `subscription_plans.upgrade_group / downgrade_group`, top-up ratio), and
2. A channel/token **routing & pricing pool** (`channels.group`, `abilities.group`, `tokens.group`, `logs.group`, `tasks.group`).

This coupling caused severe UX and pricing defects:
- Setting `vip = 0.8` in `GroupRatio` did **not** apply a 20% discount when a `vip` user called a `claude` (`1.3`) token/channel — it silently billed `1.3` unless every `(userGroup, pricingGroup)` pair was manually duplicated into `GroupGroupRatio`.
- Creating a `vip` user group leaked `vip` into channel selectors, token creation dropdowns, and Model Square as a broken/empty pricing group.
- Tokens with an empty `token.Group` routed to `UsingGroup = user.Group` (`"vip"`), failing with `503 No available channel` when channels were bound to provider groups (`default`, `claude`, `openai`, etc.).

### New Architecture (Implemented)
| Dimension | User Group (用户分组) | Pricing Group (定价分组) |
|---|---|---|
| **Domain Meaning** | Membership tier / account discount & top-up class | Channel pool, model routing & base pricing multiplier |
| **Config Option(s)** | `user_group_setting.groups` (authoritative; syncs `TopupGroupRatio`) | `GroupRatio`, `UserUsableGroups`, `GroupIcons`, `AutoGroups`, `GroupGroupRatio` (override matrix) |
| **Database Entities** | `users.group`, `subscription_plans.upgrade_group`, `subscription_plans.downgrade_group` | `channels.group`, `abilities.group`, `tokens.group`, `tokens.auto_groups`, `logs.group`, `tasks.group` |
| **Admin Discovery API** | `GET /api/user_group/` (`controller.GetAdminUserGroups`) | `GET /api/group/` (`controller.GetGroups`) |
| **User Discovery API** | Reflected via `user_group` & `user_group_discount` in `/api/pricing` and `/api/user/groups` | `GET /api/user/groups`, `GET /api/user/self/groups`, `GET /api/pricing` |

---

## 2. Canonical Billing Formula & Data Contracts

### 2.1 Single Source of Truth: `ratio_setting.ResolveGroupRatio(userGroup, pricingGroup)`
Implemented in `setting/ratio_setting/user_group.go`:

1. **Override Precedence (`Mode = "override"`):**
   If `GroupGroupRatio[userGroup][pricingGroup]` exists and satisfies `0 <= specialRatio <= 1000` (finite, non-NaN):
   ```text
   EffectiveRatio = specialRatio
   HasSpecialRatio = true
   SpecialRatio = specialRatio
   ```
2. **Default Multiplicative Composition (`Mode = "multiply"`):**
   Otherwise:
   ```text
   userDiscount = UserGroups[userGroup].DiscountRatio   (defaults to 1.0 if unknown/empty)
   pricingRatio = GroupRatio[pricingGroup]              (defaults to 1.0 if unknown/empty)
   EffectiveRatio = decimal(userDiscount) × decimal(pricingRatio)
   HasSpecialRatio = false
   SpecialRatio = -1
   ```
   - Uses `github.com/shopspring/decimal` so exact decimal products like `0.8 × 1.3 = 1.04` never suffer IEEE-754 binary float drift (`1.04000000000000004`).
   - Invalid/NaN/negative results log via `common.SysError` and fall back safely to `pricingRatio` (or `1.0`).

### 2.2 Concrete Examples
| User Group (`discount_ratio`) | Pricing Group (`GroupRatio`) | Override (`GroupGroupRatio`) | Mode | Effective Ratio |
|---|---|---|---|---|
| `vip` (`0.8`) | `claude` (`1.3`) | *(none)* | `multiply` | **`1.04`** |
| `default` (`1.0`) | `claude` (`1.3`) | *(none)* | `multiply` | **`1.3`** |
| `vip` (`0.8`) | `default` (`1.0`) | *(none)* | `multiply` | **`0.8`** |
| `vip` (`0.8`) | `claude` (`1.3`) | `vip -> claude = 0.9` | `override` | **`0.9`** |
| `vip` (`0.8`) | `free` (`0.0`) | *(none)* | `multiply` | **`0`** |
| `free_tier` (`0.0`) | `claude` (`1.3`) | *(none)* | `multiply` | **`0`** |
| `vip` (`0.8`) | `claude` (`1.3`) | `vip -> claude = 0` | `override` | **`0`** |

### 2.3 Configuration Schema: `user_group_setting.groups`
Stored in the existing `options` table under key `"user_group_setting.groups"` (no SQL DDL migration required):
```json
{
  "default": {
    "description": "Default user group",
    "discount_ratio": 1,
    "topup_ratio": 1,
    "default_pricing_group": "default"
  },
  "vip": {
    "description": "VIP user group",
    "discount_ratio": 0.8,
    "topup_ratio": 0.9,
    "default_pricing_group": "default",
    "extra_pricing_groups": ["claude_vip"],
    "excluded_pricing_groups": ["budget"]
  }
}
```
Validation rules enforced in `ValidateUserGroupsJSON(jsonStr, checkPricingGroupExists)`:
- Non-empty JSON object; `"default"` user group is mandatory.
- Rejects empty names, duplicate normalized names, and reserved names `"auto"` and `"all"`.
- `discount_ratio` must be finite and in `[0, 1000]`.
- `topup_ratio` (if 0 defaults to 1) must be finite and in `(0, 1000]`.
- `default_pricing_group` cannot be `"auto"` or `"all"`; when `checkPricingGroupExists=true` (all admin saves), it must exist in `GroupRatio`.
- `extra_pricing_groups` and `excluded_pricing_groups` cannot overlap for the same user group.

### 2.4 Consume Log & Task Billing Context Fields (Backward Compatible)
- Existing fields preserved verbatim:
  - `other.group_ratio`: final effective ratio (e.g. `1.04` or `0.9`)
  - `other.user_group_ratio`: override ratio when `HasSpecialRatio == true`, else `-1`
- New public breakdown fields added via `appendGroupRatioBreakdown` in `service/log_info_generate.go` (and persisted in `TaskBillingContext` JSON inside `tasks.private_data`):
  - `other.group_ratio_mode`: `"multiply"` | `"override"`
  - `other.user_group`: user membership group at billing time (e.g. `"vip"`)
  - `other.user_group_discount`: user discount factor at billing time (e.g. `0.8`)
  - `other.pricing_group_ratio`: base pricing group ratio at billing time (e.g. `1.3`)

---

## 3. Complete File-by-File Change Manifest

### 3.1 Backend — Domain, Billing & Routing
| File | Key Symbols / Changes |
|---|---|
| `setting/ratio_setting/user_group.go` *(new)* | `UserGroupConfig`, `UserGroupSetting`, `ResolvedGroupRatio`, `ResolveGroupRatio`, `ValidateUserGroupsJSON`, `UpdateUserGroupsFromMap`, `UpdateUserGroupsByJSONString`, `SyncTopupGroupRatioFromUserGroups`, `ContainsUserGroup`, `GetUserGroupDiscountRatio`, `GetUserGroupTopupRatio` |
| `setting/ratio_setting/group_ratio.go` | Cleaned `defaultGroupRatio` to `{"default": 1}` and `defaultGroupGroupRatio` to `{}`; replaced direct `encoding/json` with `common.UnmarshalJsonStr`; tightened `CheckGroupRatio` bounds `[0, 1000]`; added `CheckGroupGroupRatio` |
| `setting/user_usable_group.go` | Cleaned default `userUsableGroups` to `{"default": "Default group"}` (removed ghost `"vip"` pricing group) |
| `common/topup-ratio.go` | Replaced direct `encoding/json` with `common.Marshal`/`common.UnmarshalJsonStr`; added `CheckTopupGroupRatio`, `UpdateTopupGroupRatioFromMap`, `GetTopupGroupRatioCopy` |
| `types/price_data.go` | Extended `GroupRatioInfo` with `UserGroup`, `UsingGroup`, `UserGroupDiscount`, `PricingGroupRatio`, `Mode` |
| `relay/helper/price.go` | Unified `HandleGroupRatio` onto `ratio_setting.ResolveGroupRatio(...).ToGroupRatioInfo()` (flows automatically to `ModelPriceHelper`, `ModelPriceHelperPerCall`, `modelPriceHelperTiered`, `relay_task.go`, `PrepareImageBillingForRequest`, `PrepareTieredBillingForSelectedGroup`, and retry re-resolution in `controller/relay.go`) |
| `service/group.go` | Updated `GetUserUsableGroups` to apply `UserGroupConfig.ExtraPricingGroups`/`ExcludedPricingGroups`/`DefaultPricingGroup` alongside legacy `GroupSpecialUsableGroup`, and stopped injecting `userGroup` as a ghost pricing group unless `ContainsGroupRatio(userGroup)` is true; added deterministic `ResolveDefaultPricingGroup(userGroup)`; unified `GetUserGroupRatio` to `ResolveGroupRatio` |
| `service/quota.go` | Replaced duplicated ratio lookup in `PreWssConsumeQuota` with `ratio_setting.ResolveGroupRatio` and updated `relayInfo.PriceData.GroupRatioInfo` |
| `model/task.go` | Extended `TaskBillingContext` with optional `omitempty` JSON fields `UserGroup`, `UserGroupDiscount`, `PricingGroupRatio`, `GroupRatioMode` |
| `controller/relay.go` | Populated breakdown fields on `task.PrivateData.BillingContext` on task insert |
| `service/task_billing.go` | Published group ratio breakdown in `LogTaskConsumption` and `taskBillingOther`; fixed `RecalculateTaskQuotaByTokens` to prefer frozen `BillingContext.GroupRatio` (supporting explicit `0` when `GroupRatioMode != ""`) and fall back to `ResolveGroupRatio(user.Group, group)` instead of buggy `GetGroupGroupRatio(group, group)` |
| `service/log_info_generate.go` | Added `appendGroupRatioBreakdown` called from `GenerateTextOtherInfo` (covers Text, Claude, Audio, WSS) and `GenerateMjOtherInfo` |
| `middleware/auth.go` | Replaced `UsingGroup = userCache.Group` when `token.Group == ""` with `service.ResolveDefaultPricingGroup(userGroup)` (returns 403 `MsgAuthTokenGroupForbidden` if no usable pricing group exists) |
| `middleware/distributor.go` | Fixed `/pg/chat/completions` group authorization to check `service.GroupInUserUsableGroups(ContextKeyUserGroup, playgroundRequest.Group)` and verify `ContainsGroupRatio` (unless `"auto"`) |
| `middleware/model-rate-limit.go` | Updated `ModelRequestRateLimit` to prefer `ContextKeyUsingGroup` before `ContextKeyTokenGroup` / `ContextKeyUserGroup` |

### 3.2 Backend — Options, Bootstrap, APIs & Validation
| File | Key Symbols / Changes |
|---|---|
| `model/option.go` | Deferred `user_group_setting.groups` application in `LoadOptionsFromDatabase` after main loop so legacy `TopupGroupRatio` never overwrites it; added `ensureUserGroupsBootstrapped()` (idempotent, legacy-safe `DiscountRatio: 1` on upgrade, default `default/vip` on fresh DB); wired `validateOptionValue` for `user_group_setting.groups`, `GroupRatio`, `GroupGroupRatio`, `TopupGroupRatio`; added `InvalidatePricingCache()` on group ratio/usable/user-group updates and `TopupGroupRatio` OptionMap sync in `handleConfigUpdate` |
| `controller/option.go` | Added validation for `user_group_setting.groups`, `GroupGroupRatio`, `TopupGroupRatio`; added write-through sync when legacy `TopupGroupRatio` option is updated directly |
| `controller/group.go` | Added `AdminUserGroupItem` & `GetAdminUserGroups` (`GET /api/user_group/`); sorted `GetGroups` (`GET /api/group/`); enriched `GetUserGroups` (`/api/user/groups` & `/api/user/self/groups`) with `base_ratio`, `user_discount_ratio`, `is_override`, `ratio_mode` |
| `router/api-router.go` | Registered `GET /api/user_group/` under `middleware.AdminAuth()` |
| `controller/pricing.go` | Updated `GetPricing` to resolve effective ratios via `ratio_setting.ResolveGroupRatio` and expose `base_group_ratio`, `group_ratio_mode`, `user_group`, `user_group_discount` |
| `controller/subscription.go` | Validated `UpgradeGroup` and `DowngradeGroup` against `ratio_setting.ContainsUserGroup` instead of `GroupRatio` |
| `controller/user.go` | Validated `User.Group` against `ratio_setting.ContainsUserGroup` in `CreateUser` (when non-empty) and `UpdateUser` (when non-empty and changed) |
| `controller/token.go` | Validated `Token.Group` against `service.IsUserSelectableGroup` in `AddToken` and `UpdateToken` (when changed and not `""`/`"auto"`) |

### 3.3 Backend Tests
| File | Coverage |
|---|---|
| `setting/ratio_setting/user_group_test.go` *(new)* | Deterministic table tests for `ResolveGroupRatio` (exact `0.8 × 1.3 = 1.04`, zeros, overrides, zero override, unknown fallback, `TopupGroupRatio` sync) and `ValidateUserGroupsJSON` (all bounds/reserved/default/overlap cases) |
| `relay/helper/price_test.go` | Added `TestSeparatedUserAndPricingGroupBillingFormula` covering legacy token ratio, `tiered_expr`, `ModelPriceHelperPerCall`, `GroupGroupRatio` override precedence, and `auto_group` switching |
| `controller/group_test.go` | Added `TestSeparatedUserGroupsAndPricingGroupsEndpoints` covering `/api/group/` vs `/api/user_group/`, `ResolveDefaultPricingGroup`, `extra_pricing_groups` visibility isolation, no ghost `"vip"` pricing group, and `/api/pricing` effective ratio `1.04` |
| `model/option_auto_group_test.go` | Added `TestEnsureUserGroupsBootstrappedLegacySafeAndIdempotent` proving legacy DB gets `DiscountRatio=1`, preserves `TopupRatio`, maps `DefaultPricingGroup`, and repeated `InitOptionMap` preserves admin edits |
| `controller/model_list_test.go` | Updated `TestGetUserModelsExpandsAutoGroupsInConfiguredOrder` to explicitly seed `GroupRatio` for its test pricing group `"vip"` |
| `controller/responses_websocket_test.go` | Updated `TestResponsesWSRequestRunnerRefreshesBillingContextAndCleansBody` to assert `ContextKeyUserGroup == "updated"` and `ContextKeyUsingGroup == "default"` |

### 3.4 Frontend & i18n
| File(s) | Changes |
|---|---|
| `web/src/features/system-settings/types.ts`, `models/index.tsx`, `billing/index.tsx`, `billing/section-registry.tsx`, `models/ratio-settings-card.tsx` | Added `'user_group_setting.groups'` (`UserGroups`) state/schema/defaults; ordered `GroupRatio` save before `user_group_setting.groups` so newly created pricing groups pass backend `default_pricing_group` validation in a single save |
| `web/src/features/system-settings/models/group-ratio-form.tsx`, `group-ratio-visual-editor.tsx`, `group-special-usable-editor.tsx` | Added **User groups** visual editor tab (`discount_ratio`, `topup_ratio`, `default_pricing_group`, `description`; `default` row protected); removed `Top-up ratio` from Pricing Groups table; updated **Special ratio rules** & **Group visibility** outer selectors to read User Groups and inner selectors to read Pricing Groups; added multiplied default ratio hint `(instead of 1.04 = 0.8 × 1.3)`; updated Usage Guide copy |
| `web/src/features/users/api.ts`, `users-mutate-drawer.tsx`, `users-table.tsx` | Added `getAdminUserGroups()` calling `GET /api/user_group/`; switched user drawer and table group filter to User Groups (displaying discount ratio label when `!== 1`) |
| `web/src/features/channels/api.ts` | Decoupled `getGroups()` from `users/api.ts` so channels directly query `GET /api/group/` (Pricing Groups) |
| `web/src/features/subscriptions/api.ts`, `subscriptions-mutate-drawer.tsx` | Switched plan `upgrade_group`/`downgrade_group` selectors to `getUserGroupOptions()` (`GET /api/user_group/`) |
| `web/src/features/pricing/types.ts`, `hooks/use-pricing-data.ts`, `index.tsx` | Consumed `base_group_ratio`, `group_ratio_mode`, `user_group`, `user_group_discount`; displayed active user discount pill (`vip 0.8x`) and breakdown tooltip on pricing group chips (`1.04x (vip 0.8x × claude 1.3x)`) |
| `web/src/features/usage-logs/types.ts`, `columns/common-logs-columns.tsx`, `dialogs/details-dialog.tsx` | Displayed multiply breakdown (`1.04x (vip 0.8x × claude 1.3x)`) in consume log details & table summary while keeping historical logs and override logs 100% backward compatible |
| `web/src/features/system-settings/models/__tests__/group-pricing-decimals.test.tsx`, `group-settings.test.tsx`, `web/src/features/users/components/__tests__/*` | Updated mocks for `/api/user_group/` and added assertions for User Groups decimal inputs, `TopupGroupRatio` sync, and override multiply hint |
| `web/src/i18n/locales/{en,zh,zh-TW,fr,ja,ru,vi}.json` | Added 25 new UI & API error keys across all 7 locales (175 entries) via script + `bun run i18n:sync` |

---

## 4. Latent Bugs Found & Fixed During Implementation

1. **`service/quota.go` (`PreWssConsumeQuota`):** Previously bypassed `HandleGroupRatio` and hand-rolled `GetGroupRatio` + `GetGroupGroupRatio`. Unified to `ratio_setting.ResolveGroupRatio` and kept `relayInfo.PriceData.GroupRatioInfo` synchronized.
2. **`service/task_billing.go` (`RecalculateTaskQuotaByTokens`):** Previously called `GetGroupGroupRatio(group, group)` (passing pricing group as BOTH user group and pricing group, ignoring `user.Group` entirely). Fixed to prefer frozen `task.PrivateData.BillingContext.GroupRatio` (preserving explicit `0` via `GroupRatioMode != ""`) and fall back to `ResolveGroupRatio(user.Group, group)`.
3. **`middleware/distributor.go` (`/pg/chat/completions`):** Previously called `service.GroupInUserUsableGroups(usingGroup, playgroundRequest.Group)` with `ContextKeyUsingGroup` instead of `ContextKeyUserGroup` and skipped `ContainsGroupRatio` validation. Fixed to check `ContextKeyUserGroup` + `ContainsGroupRatio`.
4. **`middleware/model-rate-limit.go` (`ModelRequestRateLimit`):** Previously fell back to `ContextKeyUserGroup` when `TokenGroup == ""`. Updated to prefer `ContextKeyUsingGroup` so group rate limits apply to the resolved pricing group.
5. **`middleware/auth.go` (`TokenAuth`):** Empty `token.Group` previously assigned `UsingGroup = userCache.Group`, breaking routing whenever `user.Group` was not a channel group. Fixed via `service.ResolveDefaultPricingGroup(userGroup)`.

---

## 5. Legacy Upgrade Safety & Database Compatibility

- **Zero Schema Migration:** `user_group_setting.groups` lives in the existing `options` table; `TaskBillingContext` breakdown fields live inside existing JSON column `tasks.private_data`. No `ALTER TABLE` or index changes were introduced.
- **Zero Silent Double-Discounting on Upgrade:** `ensureUserGroupsBootstrapped()` inspects existing `users.group`, `subscription_plans.upgrade_group/downgrade_group`, `TopupGroupRatio`, `GroupGroupRatio`, and `GroupSpecialUsableGroup`. On any legacy database (existing `GroupRatio`/`GroupGroupRatio`/`TopupGroupRatio` option rows or non-default DB user groups), bootstrapped user groups receive **`discount_ratio = 1.0`** and preserve their existing `topup_ratio` and `default_pricing_group` (`name` if it exists in `GroupRatio`, else `"default"`). Existing pricing behavior remains 100% identical until the administrator explicitly configures discounts.
- **Option Load Precedence:** `LoadOptionsFromDatabase()` defers `user_group_setting.groups` until after all other options are loaded, ensuring `TopupGroupRatio` row iteration order can never clobber `user_group_setting.groups` on startup or `SyncOptions` reload.
- **Cross-DB Compatibility Notes:**
  - `ensureUserGroupsBootstrapped()` uses GORM `First`, `FirstOrCreate`, `Distinct`, `Pluck`, `Migrator().HasTable`, and `commonGroupCol` (`"group"` on PostgreSQL, `` `group` `` on MySQL/SQLite).
  - **Verified engines in this session:** SQLite (`:memory:` via `go test`) and local PostgreSQL (live `go run main.go` startup + repeated boot + `/api/pricing` smoke test).
  - **Unverified engine (disclosed explicitly):** MySQL >= 5.7.8 was **not** executed against a live MySQL instance in this workspace; Codex should inspect `ensureUserGroupsBootstrapped()` (`model/option.go`) for MySQL quoting/GORM compatibility.

---

## 6. Billing Safety & Project Invariants Checklist

- [x] **No bare `int(...)` quota casts:** All quota conversions continue using `common.QuotaFromFloatStrict`, `common.QuotaFromFloatChecked`, `common.QuotaFromDecimalChecked`, and `billingexpr.QuotaRoundStrict`.
- [x] **Bounded multipliers:** `discount_ratio` bounded to `[0, 1000]`, `topup_ratio` bounded to `(0, 1000]`, `GroupRatio` & `GroupGroupRatio` bounded to `[0, 1000]`, rejecting NaN/Inf/negative values.
- [x] **No float drift in group product:** `ResolveGroupRatio` uses `shopspring/decimal` for `userDiscount × pricingRatio`.
- [x] **No direct `encoding/json` calls in root business code:** All new/modified Go business code uses `common.Marshal` / `common.Unmarshal` / `common.UnmarshalJsonStr`.
- [x] **Pre-consume & settle parity:** Text, Claude, Audio, Realtime WSS, Image, Midjourney, Tiered Expression, Task Plugin, and `auto_group` retry paths all resolve through `ResolveGroupRatio`.
- [x] **Admin-only vs public log scopes:** New breakdown fields (`group_ratio_mode`, `user_group`, `user_group_discount`, `pricing_group_ratio`) are user-safe public billing parameters; saturation/routing diagnostics remain in `admin_info`.
- [x] **No unrequested files under `docs/` or `plugins/`.**

---

## 7. Verification Commands & Observed Results

| Check | Command | Result |
|---|---|---|
| Go full build | `go build ./...` | **PASS** (exit 0) |
| Go targeted & new unit tests | `go test -v -count=1 ./setting/ratio_setting -run 'TestResolveGroupRatio\|TestValidateUserGroupsJSON'`, `./relay/helper -run 'TestSeparatedUserAndPricingGroupBillingFormula'`, `./controller -run 'TestGetUserGroupsIncludesConfiguredIcons\|TestSeparatedUserGroupsAndPricingGroupsEndpoints\|TestGetUserModelsExpandsAutoGroupsInConfiguredOrder\|TestResponsesWSRequestRunnerRefreshesBillingContextAndCleansBody'`, `./model -run 'TestEnsureUserGroupsBootstrappedLegacySafeAndIdempotent\|TestValidateOptionValue'` | **PASS** (all passed) |
| Go package test suites | `go test -count=1 ./common ./setting/ratio_setting ./relay/helper ./service ./middleware ./controller ./model` | **PASS** on `common`, `setting/ratio_setting`, `relay/helper`, `service`, `model`, and all group/controller tests after updating `TestResponsesWSRequestRunnerRefreshesBillingContextAndCleansBody`. *(Note: `middleware.TestAccessAndPanicLogsFollowLogRotation` hit an unrelated Windows `TempDir` file-lock error on log file cleanup.)* |
| Go static analysis | `go vet ./...` | **PASS** (exit 0) |
| Frontend format & lint | `bunx oxfmt` + `bunx oxlint` on all modified files | **PASS** (0 errors in our edits; 3 pre-existing `react(incompatible-library)` warnings on untouched `form.watch`/`useReactTable` lines in existing files) |
| Frontend TypeScript check | `bun check -b` | **PASS** (0 errors across 1,538 files) |
| Frontend Vitest suites | `bunx vitest run src/features/system-settings/models/__tests__/group-pricing-decimals.test.tsx src/features/system-settings/models/__tests__/group-settings.test.tsx src/features/users/components/__tests__/ src/features/channels/components/__tests__/group-filter.test.tsx src/features/pricing/ src/features/usage-logs/components/__tests__/group-filter.test.tsx` | **PASS** (20/20 files, 359/359 tests) |
| Frontend i18n sync | `bun run i18n:sync` | **PASS** (all 7 locales updated & sorted) |
| Frontend production build | `bun run build` | **PASS** (exit 0) |

---

## 8. Targeted Adversarial Review Checklist for Codex

Please scrutinize the following high-risk surfaces during code review:

1. **Billing Consistency Across Every Entrypoint:**
   - Verify whether any remaining code path still calls `ratio_setting.GetGroupRatio` or `ratio_setting.GetGroupGroupRatio` directly instead of `ratio_setting.ResolveGroupRatio` (check `service/quota.go`, `service/text_quota.go`, `service/task_billing.go`, `service/tiered_settle.go`, `relay/helper/price.go`, `relay/relay_task.go`, `controller/pricing.go`, `controller/group.go`).
   - Verify `auto_group` failover retry (`controller/relay.go:337` → `helper.HandleGroupRatio` → `service.PrepareTieredBillingForSelectedGroup` / `relay_task.go`) re-computes `EffectiveRatio` for `(UserGroup, newlySelectedPricingGroup)` and updates `TieredBillingSnapshot.GroupRatio` before upstream dispatch.
2. **Zero Ratio & Free Group Edge Cases:**
   - Confirm `discount_ratio == 0` OR `pricing_group_ratio == 0` OR explicit `GroupGroupRatio[u][p] == 0` produces `EffectiveRatio == 0`, skips pre-consume when `EnableFreeModelPreConsume == false`, and settles `0` quota (including in `RecalculateTaskQuotaByTokens` where `bc.GroupRatio == 0 && bc.GroupRatioMode != ""`).
3. **Option Persistence & Race Conditions:**
   - Inspect `model/option.go`: `ensureUserGroupsBootstrapped()`, `LoadOptionsFromDatabase()`, `handleConfigUpdate()`, and `controller/option.go` legacy `TopupGroupRatio` writeback. Confirm no lock inversion (`common.OptionMapRWMutex` vs `updatePricingLock` vs `userGroupMap`), no ping-pong write loops under multi-node `SyncOptions`, and valid MySQL/PostgreSQL/SQLite GORM queries.
   - Check what happens if an administrator deletes a pricing group from `GroupRatio` while a `UserGroupConfig.DefaultPricingGroup` still references it: currently `CheckGroupRatio` does not block deleting a referenced pricing group, and runtime `ResolveDefaultPricingGroup` gracefully falls back to `"default"` or first sorted usable pricing group (or 403 if none). Assess whether a stricter save-time reference check is desirable.
4. **Access Control & Authorization Boundaries:**
   - Verify non-admin users cannot access `GET /api/user_group/`.
   - Verify a user cannot create/update a token (`controller/token.go`) or submit a playground request (`middleware/distributor.go`) with a user-group name (like `"vip"`) or an excluded/non-existent pricing group.
   - Verify `controller/subscription.go` and `controller/user.go` reject invalid user group names while permitting edits to unrelated fields on legacy users whose group has not been migrated yet.
5. **Frontend Save Ordering & Legacy Compatibility:**
   - Inspect `web/src/features/system-settings/models/ratio-settings-card.tsx` (`saveGroupRatios`): confirm `GroupRatio` is always saved before `user_group_setting.groups`, and check behavior if `user_group_setting.groups` is `{}` (e.g., if `GroupRatioForm` is opened before options finish loading or in older mocked fixtures).
   - Inspect `web/src/features/system-settings/models/group-ratio-visual-editor.tsx`: confirm editing `Pricing groups` does not clobber `TopupGroupRatio` or `UserGroups`, and deleting a user group cannot remove `"default"`.
   - Inspect `web/src/features/usage-logs/`: confirm historical consume logs (which lack `group_ratio_mode` / `user_group_discount`) render identically to before.
