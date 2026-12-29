/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { z } from 'zod'

import { formatLocalCurrencyAmount, getCurrencyDisplay } from '@/lib/currency'
import { formatNumber } from '@/lib/format'

export type BalanceCompareOperator = 'gt' | 'gte'
export type GroupAccessMatchMode = 'all' | 'any'

export type GroupAccessRuleConfig = {
  enabled: boolean
  match_mode?: GroupAccessMatchMode
  min_balance?: number
  balance_operator?: BalanceCompareOperator
  min_used_quota?: number
  min_topup_amount?: number
  min_request_count?: number
  min_aff_count?: number
  exempt_admin?: boolean
}

export type GroupAccessMetric =
  | 'balance'
  | 'used_quota'
  | 'topup_amount'
  | 'request_count'
  | 'aff_count'

export type GroupAccessCondition = {
  metric: GroupAccessMetric
  operator: BalanceCompareOperator
  required: number
  current: number
}

export type GroupAccessEvalResult = {
  allowed: boolean
  exempt?: boolean
  rule?: GroupAccessRuleConfig
  unmet_conditions?: GroupAccessCondition[]
}

type TranslateFn = (key: string, options?: Record<string, unknown>) => string

export function hasPositiveAccessThreshold(
  rule?: GroupAccessRuleConfig | null
): boolean {
  if (!rule) return false
  return Boolean(
    (rule.min_balance && rule.min_balance > 0) ||
      (rule.min_used_quota && rule.min_used_quota > 0) ||
      (rule.min_topup_amount && rule.min_topup_amount > 0) ||
      (rule.min_request_count && rule.min_request_count > 0) ||
      (rule.min_aff_count && rule.min_aff_count > 0)
  )
}

function decimalParts(raw: string): [bigint, number] {
  const normalized = raw.trim().replace(/^\+/, '')
  const [digits, exponent = '0'] = normalized.toLowerCase().split('e')
  const [whole, fraction = ''] = digits.split('.')
  const coefficient = (whole + fraction).replace(/0+$/, '')
  const scale = Number(exponent) + whole.length - coefficient.length
  return [BigInt(coefficient === '-' ? '0' : coefficient), scale]
}

export function exactInput(raw: string): boolean {
  const trimmed = raw.trim()
  if (
    !trimmed ||
    trimmed.length > 400 ||
    !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(trimmed)
  ) {
    return false
  }
  const number = Number(trimmed)
  if (!Number.isFinite(number)) return false
  const [a, e] = decimalParts(trimmed)
  const [b, f] = decimalParts(String(number))
  return a === b && (a === 0n || e === f)
}

export function scaleGroupAmount(
  value: number,
  factor: number,
  divide = false
): number {
  if (!Number.isFinite(value) || !Number.isFinite(factor) || factor <= 0) {
    return Number.NaN
  }
  const [a, e] = decimalParts(String(value))
  const [b, f] = decimalParts(String(factor))
  // Keep guard digits for a full double even with a 17-digit divisor.
  if (divide) {
    return Number(`${(a * 10n ** 40n) / b}e${e - f - 40}`)
  }
  return Number(`${a * b}e${e + f}`)
}

const threshold = z.number().min(0).max(1_000_000_000)
const accessRuleSchema = z.strictObject({
  enabled: z.boolean().optional(),
  exempt_admin: z.boolean().optional(),
  match_mode: z.string().trim().toLowerCase().pipe(z.enum(['', 'any', 'all'])).optional(),
  balance_operator: z.string().trim().toLowerCase().pipe(z.enum(['', 'gt', 'gte'])).optional(),
  min_balance: threshold.optional(),
  min_used_quota: threshold.optional(),
  min_topup_amount: threshold.optional(),
  min_request_count: threshold.int().optional(),
  min_aff_count: threshold.int().optional(),
})

export function validAccessRule(rule?: GroupAccessRuleConfig): boolean {
  return !rule || (accessRuleSchema.safeParse(rule).success &&
    (!rule.enabled || hasPositiveAccessThreshold(rule)))
}

export function validGroupAccessRules(raw: string, ratios: string): boolean {
  try {
    const rules = JSON.parse(raw)
    if (!rules || typeof rules !== 'object' || Array.isArray(rules)) return false
    const names = new Set<string>()
    const pools = Object.keys(rules).length ? JSON.parse(ratios || '{}') : {}
    let keys = 0
    for (const [key, value] of Object.entries(rules)) {
      const name = key.trim()
      if (!name || name === 'auto' || name === 'all' || names.has(name) ||
          !Object.hasOwn(pools, name) || !value || !validAccessRule(value as GroupAccessRuleConfig)) {
        return false
      }
      names.add(name)
      keys += 1 + Object.keys(value).length
    }
    // JSON.parse loses duplicate keys and numeric precision. Check the original tokens too.
    for (const [token, colon] of raw.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g)) {
      if (colon) keys--
      else if (!token.startsWith('"') && !exactInput(token)) return false
    }
    return keys === 0
  } catch {
    return false
  }
}

function accessMoney(usd: number, locale?: string, current = false): string {
  const { meta } = getCurrencyDisplay()
  const tokens = meta.kind === 'tokens'
  const amount = scaleGroupAmount(usd, tokens ? meta.quotaPerUnit : meta.exchangeRate)
  if (!Number.isFinite(amount)) return '-'
  if (tokens && (current || Number.isInteger(amount))) {
    return formatNumber(Math.round(amount), locale)
  }
  const digits = Math.max(0, -decimalParts(String(amount))[1])
  if (tokens || digits > 20) return meta.kind === 'tokens' ? String(amount) : meta.symbol + amount
  return formatLocalCurrencyAmount(amount, { locale, abbreviate: false, digitsLarge: digits, digitsSmall: digits })
}

export function serializeGroupAccessRule(
  raw?: GroupAccessRuleConfig | null
): GroupAccessRuleConfig | undefined {
  if (!raw) return undefined
  const minBalance =
    raw.min_balance && Number.isFinite(raw.min_balance) && raw.min_balance > 0
      ? Math.min(raw.min_balance, 1_000_000_000)
      : 0
  const minUsed =
    raw.min_used_quota &&
    Number.isFinite(raw.min_used_quota) &&
    raw.min_used_quota > 0
      ? Math.min(raw.min_used_quota, 1_000_000_000)
      : 0
  const minTopup =
    raw.min_topup_amount &&
    Number.isFinite(raw.min_topup_amount) &&
    raw.min_topup_amount > 0
      ? Math.min(raw.min_topup_amount, 1_000_000_000)
      : 0
  const minReqs =
    raw.min_request_count &&
    Number.isFinite(raw.min_request_count) &&
    raw.min_request_count > 0
      ? Math.min(Math.round(raw.min_request_count), 1_000_000_000)
      : 0
  const minAff =
    raw.min_aff_count &&
    Number.isFinite(raw.min_aff_count) &&
    raw.min_aff_count > 0
      ? Math.min(Math.round(raw.min_aff_count), 1_000_000_000)
      : 0

  if (
    !raw.enabled &&
    minBalance === 0 &&
    minUsed === 0 &&
    minTopup === 0 &&
    minReqs === 0 &&
    minAff === 0
  ) {
    return undefined
  }

  return {
    enabled: Boolean(raw.enabled),
    match_mode: raw.match_mode?.trim().toLowerCase() === 'any' ? 'any' : 'all',
    ...(minBalance > 0
      ? {
          min_balance: minBalance,
          balance_operator: raw.balance_operator?.trim().toLowerCase() === 'gte' ? 'gte' : 'gt',
        }
      : {}),
    ...(minUsed > 0 ? { min_used_quota: minUsed } : {}),
    ...(minTopup > 0 ? { min_topup_amount: minTopup } : {}),
    ...(minReqs > 0 ? { min_request_count: minReqs } : {}),
    ...(minAff > 0 ? { min_aff_count: minAff } : {}),
    exempt_admin: raw.exempt_admin ?? true,
  }
}

export function parseGroupAccessRulesMap(
  raw?: string
): Record<string, GroupAccessRuleConfig> {
  if (!raw?.trim()) return {}
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    const result: Record<string, GroupAccessRuleConfig> = Object.create(null)
    for (const [key, value] of Object.entries(
      parsed as Record<string, unknown>
    )) {
      const name = key.trim()
      if (
        !name ||
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value)
      ) {
        continue
      }
      const serialized = serializeGroupAccessRule(
        value as GroupAccessRuleConfig
      )
      if (serialized) {
        result[name] = serialized
      }
    }
    return result
  } catch {
    return {}
  }
}

export function formatGroupAccessRuleSummary(
  rule: GroupAccessRuleConfig | undefined,
  locale: string | undefined,
  t: TranslateFn
): string | null {
  if (!rule?.enabled) return null
  const parts: string[] = []
  if (rule.min_balance && rule.min_balance > 0) {
    const op = rule.balance_operator === 'gte' ? '≥' : '>'
    parts.push(
      `${t('Balance')} ${op} ${accessMoney(rule.min_balance, locale)}`
    )
  }
  if (rule.min_used_quota && rule.min_used_quota > 0) {
    parts.push(
      `${t('Spend')} ≥ ${accessMoney(rule.min_used_quota, locale)}`
    )
  }
  if (rule.min_topup_amount && rule.min_topup_amount > 0) {
    parts.push(
      `${t('Top-up')} ≥ ${accessMoney(rule.min_topup_amount, locale)}`
    )
  }
  if (rule.min_request_count && rule.min_request_count > 0) {
    parts.push(`${formatNumber(rule.min_request_count, locale)} ${t('req')}`)
  }
  if (rule.min_aff_count && rule.min_aff_count > 0) {
    parts.push(`${formatNumber(rule.min_aff_count, locale)} ${t('invites')}`)
  }
  if (parts.length === 0) return t('Needs threshold')
  const separator = rule.match_mode === 'any' ? ' / ' : ' + '
  return parts.join(separator)
}

export function formatGroupAccessConditionLabel(
  condition: GroupAccessCondition,
  locale: string | undefined,
  t: TranslateFn,
  includeCurrent = true
): string {
  const formatMoney = (usd: number) => accessMoney(usd, locale)

  let base = ''
  switch (condition.metric) {
    case 'balance': {
      const op = condition.operator === 'gte' ? '≥' : '>'
      base = `${t('Balance')} ${op} ${formatMoney(condition.required)}`
      if (includeCurrent) {
        return t('{{requirement}} (current {{current}})', {
          requirement: base,
          current: accessMoney(condition.current, locale, true),
        })
      }
      return base
    }
    case 'used_quota': {
      base = `${t('Spend')} ≥ ${formatMoney(condition.required)}`
      if (includeCurrent) {
        return t('{{requirement}} (current {{current}})', {
          requirement: base,
          current: accessMoney(condition.current, locale, true),
        })
      }
      return base
    }
    case 'topup_amount': {
      base = `${t('Top-up')} ≥ ${formatMoney(condition.required)}`
      if (includeCurrent) {
        return t('{{requirement}} (current {{current}})', {
          requirement: base,
          current: accessMoney(condition.current, locale, true),
        })
      }
      return base
    }
    case 'request_count': {
      base = `${t('Requests')} ≥ ${formatNumber(Math.round(condition.required), locale)}`
      if (includeCurrent) {
        return t('{{requirement}} (current {{current}})', {
          requirement: base,
          current: formatNumber(Math.round(condition.current), locale),
        })
      }
      return base
    }
    case 'aff_count': {
      base = `${t('Invites')} ≥ ${formatNumber(Math.round(condition.required), locale)}`
      if (includeCurrent) {
        return t('{{requirement}} (current {{current}})', {
          requirement: base,
          current: formatNumber(Math.round(condition.current), locale),
        })
      }
      return base
    }
    default:
      return ''
  }
}

export function formatGroupAccessUnmetReason(
  status: GroupAccessEvalResult | undefined,
  locale: string | undefined,
  t: TranslateFn,
  includeCurrent = true
): string | null {
  if (!status || status.allowed) return null
  const conditions = status.unmet_conditions ?? []
  if (conditions.length === 0) {
    return formatGroupAccessRuleSummary(status.rule, locale, t)
  }
  const parts = conditions
    .map((cond) =>
      formatGroupAccessConditionLabel(cond, locale, t, includeCurrent)
    )
    .filter(Boolean)
  if (parts.length === 0) return null
  const isAny = status.rule?.match_mode === 'any' && parts.length > 1
  const joined = parts.join(isAny ? ` / ` : ' · ')
  return isAny
    ? t('Meet any: {{conditions}}', { conditions: joined })
    : joined
}

export function hasBalanceOrTopupUnmet(
  status: GroupAccessEvalResult | undefined
): boolean {
  if (!status || status.allowed) return false
  return Boolean(
    status.unmet_conditions?.some(
      (cond) => cond.metric === 'balance' || cond.metric === 'topup_amount'
    )
  )
}
