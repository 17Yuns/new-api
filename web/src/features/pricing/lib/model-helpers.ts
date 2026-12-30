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
import { resolveModelProvider } from '@/lib/model-provider'

import { EXCLUDED_GROUPS, FILTER_ALL, QUOTA_TYPE_VALUES } from '../constants'
import type { PricingModel } from '../types'

// ----------------------------------------------------------------------------
// Model Helper Utilities
// ----------------------------------------------------------------------------

/**
 * Get available groups for a model
 */
export function getAvailableGroups(
  model: PricingModel,
  usableGroup: Record<string, { desc: string; ratio: number }>
): string[] {
  const modelEnableGroups = Array.isArray(model.enable_groups)
    ? model.enable_groups
    : []
  const allowAll = modelEnableGroups.includes('all')

  return Object.keys(usableGroup)
    .filter((g) => !EXCLUDED_GROUPS.includes(g))
    .filter((g) => allowAll || modelEnableGroups.includes(g))
}

/**
 * Read a configured group ratio while preserving valid zero ratios.
 */
export function getConfiguredGroupRatio(
  groupRatio: Record<string, number>,
  group: string,
  fallback = 1
): number {
  const ratio = groupRatio[group]
  return typeof ratio === 'number' && Number.isFinite(ratio) ? ratio : fallback
}

export type DisplayGroupSelection = {
  group: string | null
  ratio: number
}

/**
 * Resolve both the effective pricing group and its multiplier for summary prices.
 *
 * When a specific group filter is active and enabled on the model, applies that
 * group's effective ratio. Otherwise ("All Groups"), keeps the model's base
 * price (applying only the signed-in user's membership discount if present) so
 * channel group multipliers are only applied after choosing a group.
 */
export function getDisplayGroupSelection(
  model: PricingModel,
  selectedGroup?: string
): DisplayGroupSelection {
  const modelEnableGroups = Array.isArray(model.enable_groups)
    ? model.enable_groups
    : []
  const groupRatio = model.group_ratio || {}
  const fallbackRatio =
    typeof model.user_group_discount === 'number' &&
    Number.isFinite(model.user_group_discount) &&
    model.user_group_discount >= 0
      ? model.user_group_discount
      : 1

  if (
    selectedGroup &&
    selectedGroup !== FILTER_ALL &&
    (modelEnableGroups.includes(selectedGroup) ||
      modelEnableGroups.includes('all'))
  ) {
    return {
      group: selectedGroup,
      ratio: getConfiguredGroupRatio(groupRatio, selectedGroup, fallbackRatio),
    }
  }

  return { group: null, ratio: fallbackRatio }
}

/**
 * Resolve the multiplier used by model square summary prices.
 *
 * When no specific group is selected, returns the base multiplier (or the
 * signed-in user's discount ratio). When a group filter is active, returns
 * that group's effective ratio.
 */
export function getDisplayGroupRatio(
  model: PricingModel,
  selectedGroup?: string
): number {
  return getDisplayGroupSelection(model, selectedGroup).ratio
}

/**
 * Format a numeric multiplier without a trailing "x" (e.g. 0.56 -> "0.56").
 */
export function formatRatioValue(ratio: number | undefined): string | null {
  if (ratio == null || !Number.isFinite(ratio)) return null
  return Number.isInteger(ratio)
    ? ratio.toString()
    : ratio.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
}

/**
 * Format a numeric multiplier with a trailing "x" (e.g. 0.56 -> "0.56x").
 */
export function formatCompactMultiplier(
  ratio: number | undefined
): string | null {
  const formatted = formatRatioValue(ratio)
  return formatted ? `${formatted}x` : null
}

/**
 * Compute integer percentage savings when effectiveRatio is lower than baseRatio.
 */
export function getDiscountSavingsPercent(
  effectiveRatio: number,
  baseRatio: number | undefined
): number | null {
  if (
    baseRatio == null ||
    !Number.isFinite(baseRatio) ||
    baseRatio <= 0 ||
    !Number.isFinite(effectiveRatio) ||
    effectiveRatio < 0 ||
    effectiveRatio >= baseRatio
  ) {
    return null
  }
  const pct = Math.round((1 - effectiveRatio / baseRatio) * 100)
  return pct > 0 ? pct : null
}

/**
 * Format compact model context length label (e.g. 200000 -> "200K", 1048576 -> "1.0M").
 */
export function formatCompactContext(tokens?: number): string | null {
  if (!tokens || !Number.isFinite(tokens) || tokens <= 0) return null
  if (tokens >= 1_000_000) {
    const val = tokens / 1_000_000
    return `${Number.isInteger(val) ? val : val.toFixed(1)}M`
  }
  if (tokens >= 1_000) {
    const val = tokens / 1_000
    return `${Number.isInteger(val) ? val : val.toFixed(0)}K`
  }
  return String(tokens)
}

/**
 * Build a human-readable multiplier breakdown (e.g. "svip 0.7x × gemini 0.8x").
 */
export function formatRatioBreakdown(params: {
  group: string
  baseRatio?: number
  mode?: string
  userGroup?: string
  userGroupDiscount?: number
  specialOverrideLabel: string
}): string | null {
  if (params.mode === 'override') {
    return params.specialOverrideLabel
  }
  if (
    params.userGroup &&
    params.userGroupDiscount != null &&
    params.userGroupDiscount !== 1 &&
    params.baseRatio != null
  ) {
    return `${params.userGroup} ${formatCompactMultiplier(params.userGroupDiscount)} × ${params.group} ${formatCompactMultiplier(params.baseRatio)}`
  }
  return null
}

/**
 * Replace model placeholder in endpoint path
 */
export function replaceModelInPath(path: string, modelName: string): string {
  const encoded = modelName
    .split('/')
    .map((segment) => encodeURIComponent(segment).replaceAll("'", '%27'))
    .join('/')
  return path.replaceAll('{model}', () => encoded)
}

/**
 * Resolve the Lobe icon identifier for a pricing group, checking admin-configured
 * group icons first and falling back to provider inference from the group name.
 */
export function resolveGroupIconName(
  group: string,
  groupIcons?: Record<string, string>
): string | undefined {
  const configured = groupIcons?.[group]?.trim()
  if (configured) return configured
  const matched = resolveModelProvider(`${group}/`)
  if (matched?.icon) return matched.icon
  return resolveModelProvider(group)?.icon
}

/**
 * Check if model is token-based pricing
 */
export function isTokenBasedModel(model: PricingModel): boolean {
  return model.quota_type === QUOTA_TYPE_VALUES.TOKEN
}
