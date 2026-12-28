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
import type { CSSProperties } from 'react'

import type { UserAvatarStyle } from '@/lib/avatar'

export const USER_GROUP_BADGE_ICONS = [
  'crown',
  'gem',
  'sparkles',
  'flame',
  'star',
  'shield',
  'zap',
  'award',
  'rocket',
  'medal',
] as const

export type UserGroupBadgeIcon = (typeof USER_GROUP_BADGE_ICONS)[number]

export const USER_GROUP_BADGE_STYLES = [
  'default',
  'solid',
  'outline',
  'gradient',
  'glow',
  'shimmer',
] as const

export type UserGroupBadgeStyle = (typeof USER_GROUP_BADGE_STYLES)[number]

export const USER_GROUP_AVATAR_MODES = ['none', 'ring', 'fill'] as const

export type UserGroupAvatarMode = (typeof USER_GROUP_AVATAR_MODES)[number]

export type UserGroupBadgeConfig = {
  label?: string
  icon?: UserGroupBadgeIcon | ''
  style?: UserGroupBadgeStyle | ''
  color?: string
  gradient_from?: string
  gradient_via?: string
  gradient_to?: string
  gradient_angle?: number
  text_color?: string
  avatar_mode?: UserGroupAvatarMode | ''
}

export type UserGroupBadgeMap = Record<string, UserGroupBadgeConfig>

export type UserGroupAutoPromoteMatchMode = 'all' | 'any'

export type UserGroupAutoPromoteConfig = {
  enabled: boolean
  priority?: number
  match_mode?: UserGroupAutoPromoteMatchMode
  min_used_quota?: number
  min_topup_amount?: number
  min_request_count?: number
  min_aff_count?: number
  allowed_source_groups?: string[]
}

export type UserGroupBadgePreset = {
  id: string
  labelKey: string
  badge: UserGroupBadgeConfig
}

export const USER_GROUP_BADGE_PRESETS: readonly UserGroupBadgePreset[] = [
  {
    id: 'slate',
    labelKey: 'Slate Standard',
    badge: {
      style: 'outline',
      color: '#64748b',
      avatar_mode: 'none',
    },
  },
  {
    id: 'emerald',
    labelKey: 'Emerald Member',
    badge: {
      style: 'outline',
      color: '#059669',
      avatar_mode: 'none',
    },
  },
  {
    id: 'sapphire',
    labelKey: 'Sapphire Pro',
    badge: {
      style: 'gradient',
      gradient_from: '#2563eb',
      gradient_to: '#0284c7',
      gradient_angle: 135,
      text_color: '#ffffff',
      avatar_mode: 'none',
    },
  },
  {
    id: 'amethyst',
    labelKey: 'Amethyst Plus',
    badge: {
      style: 'gradient',
      gradient_from: '#4f46e5',
      gradient_to: '#7c3aed',
      gradient_angle: 135,
      text_color: '#ffffff',
      avatar_mode: 'ring',
    },
  },
  {
    id: 'imperial-gold',
    labelKey: 'Imperial Gold',
    badge: {
      icon: 'crown',
      style: 'shimmer',
      gradient_from: '#92400e',
      gradient_via: '#d97706',
      gradient_to: '#b45309',
      gradient_angle: 120,
      text_color: '#fffbeb',
      avatar_mode: 'ring',
    },
  },
  {
    id: 'obsidian-gold',
    labelKey: 'Obsidian Gold',
    badge: {
      icon: 'crown',
      style: 'glow',
      color: '#eab308',
      gradient_from: '#111113',
      gradient_via: '#27272a',
      gradient_to: '#18181b',
      gradient_angle: 135,
      text_color: '#fde68a',
      avatar_mode: 'ring',
    },
  },
  {
    id: 'aurora',
    labelKey: 'Aurora Prism',
    badge: {
      icon: 'sparkles',
      style: 'shimmer',
      gradient_from: '#4338ca',
      gradient_via: '#7e22ce',
      gradient_to: '#0e7490',
      gradient_angle: 135,
      text_color: '#ffffff',
      avatar_mode: 'ring',
    },
  },
  {
    id: 'blaze',
    labelKey: 'Blaze Flame',
    badge: {
      icon: 'flame',
      style: 'glow',
      color: '#ea580c',
      gradient_from: '#9f1239',
      gradient_via: '#ea580c',
      gradient_to: '#d97706',
      gradient_angle: 135,
      text_color: '#ffffff',
      avatar_mode: 'none',
    },
  },
  {
    id: 'cyber-neon',
    labelKey: 'Cyber Neon',
    badge: {
      icon: 'zap',
      style: 'shimmer',
      gradient_from: '#0369a1',
      gradient_via: '#4f46e5',
      gradient_to: '#7c3aed',
      gradient_angle: 135,
      text_color: '#ffffff',
      avatar_mode: 'none',
    },
  },
  {
    id: 'rose-gold',
    labelKey: 'Rose Gold',
    badge: {
      icon: 'award',
      style: 'gradient',
      gradient_from: '#be185d',
      gradient_via: '#e11d48',
      gradient_to: '#d97706',
      gradient_angle: 135,
      text_color: '#ffffff',
      avatar_mode: 'none',
    },
  },
] as const

const HEX_COLOR_PATTERN = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

export function sanitizeHexColor(value?: string | null): string | undefined {
  if (!value) return undefined
  const trimmed = value.trim()
  if (!HEX_COLOR_PATTERN.test(trimmed)) return undefined
  return trimmed.toLowerCase()
}

function expandHex(hex: string): [number, number, number] {
  const clean = hex.slice(1)
  if (clean.length === 3) {
    return [
      Number.parseInt(clean[0] + clean[0], 16),
      Number.parseInt(clean[1] + clean[1], 16),
      Number.parseInt(clean[2] + clean[2], 16),
    ]
  }
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ]
}

export function hasPositivePromoteThreshold(
  rule?: UserGroupAutoPromoteConfig | null
): boolean {
  if (!rule) return false
  return (
    (rule.min_used_quota ?? 0) > 0 ||
    (rule.min_topup_amount ?? 0) > 0 ||
    (rule.min_request_count ?? 0) > 0 ||
    (rule.min_aff_count ?? 0) > 0
  )
}

function inferEffectiveBadgeStyle(
  badge: UserGroupBadgeConfig
): UserGroupBadgeStyle {
  if (badge.style) return badge.style
  if (badge.gradient_from && badge.gradient_to) return 'gradient'
  if (badge.color) return 'solid'
  return 'default'
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = expandHex(hex).map((channel) => {
    const srgb = channel / 255
    return srgb <= 0.03928
      ? srgb / 12.92
      : Math.pow((srgb + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function getContrastingTextColor(colors: string[]): string {
  const valid = colors
    .map((c) => sanitizeHexColor(c))
    .filter((c): c is string => Boolean(c))
  if (valid.length === 0) return '#ffffff'
  const avgLum =
    valid.reduce((sum, hex) => sum + relativeLuminance(hex), 0) / valid.length
  return avgLum > 0.48 ? '#18181b' : '#ffffff'
}

export function normalizeGradientAngle(angle?: number | null): number {
  if (typeof angle !== 'number' || !Number.isFinite(angle)) return 135
  const clamped = Math.round(angle)
  if (clamped < 0) return 0
  if (clamped > 360) return 360
  return clamped
}

export function isUserGroupBadgeIcon(
  value: unknown
): value is UserGroupBadgeIcon {
  return (
    typeof value === 'string' &&
    (USER_GROUP_BADGE_ICONS as readonly string[]).includes(value)
  )
}

export function isUserGroupBadgeStyle(
  value: unknown
): value is UserGroupBadgeStyle {
  return (
    typeof value === 'string' &&
    (USER_GROUP_BADGE_STYLES as readonly string[]).includes(value)
  )
}

export function isUserGroupAvatarMode(
  value: unknown
): value is UserGroupAvatarMode {
  return (
    typeof value === 'string' &&
    (USER_GROUP_AVATAR_MODES as readonly string[]).includes(value)
  )
}

export function normalizeBadgeConfig(
  raw?: UserGroupBadgeConfig | null
): UserGroupBadgeConfig | undefined {
  if (!raw) return undefined
  const label = raw.label?.trim().slice(0, 32) || undefined
  const icon = isUserGroupBadgeIcon(raw.icon) ? raw.icon : undefined
  const style =
    isUserGroupBadgeStyle(raw.style) && raw.style !== 'default'
      ? raw.style
      : undefined
  const color = sanitizeHexColor(raw.color)
  const gradientFrom = sanitizeHexColor(raw.gradient_from)
  const gradientVia = sanitizeHexColor(raw.gradient_via)
  const gradientTo = sanitizeHexColor(raw.gradient_to)
  const textColor = sanitizeHexColor(raw.text_color)
  const avatarMode =
    isUserGroupAvatarMode(raw.avatar_mode) && raw.avatar_mode !== 'none'
      ? raw.avatar_mode
      : undefined
  const hasGradient = Boolean(
    style === 'gradient' ||
    style === 'shimmer' ||
    (style === 'glow' && (gradientFrom || gradientTo))
  )
  const gradientAngle = hasGradient
    ? normalizeGradientAngle(raw.gradient_angle)
    : undefined

  if (
    !label &&
    !icon &&
    !style &&
    !color &&
    !gradientFrom &&
    !gradientVia &&
    !gradientTo &&
    !textColor &&
    !avatarMode
  ) {
    return undefined
  }

  return {
    ...(label ? { label } : {}),
    ...(icon ? { icon } : {}),
    ...(style ? { style } : {}),
    ...(color ? { color } : {}),
    ...(gradientFrom ? { gradient_from: gradientFrom } : {}),
    ...(gradientVia ? { gradient_via: gradientVia } : {}),
    ...(gradientTo ? { gradient_to: gradientTo } : {}),
    ...(gradientAngle !== undefined ? { gradient_angle: gradientAngle } : {}),
    ...(textColor ? { text_color: textColor } : {}),
    ...(avatarMode ? { avatar_mode: avatarMode } : {}),
  }
}

export function hasCustomBadgeVisual(
  badge?: UserGroupBadgeConfig | null
): boolean {
  const normalized = normalizeBadgeConfig(badge)
  if (!normalized) return false
  return Boolean(
    normalized.style ||
    normalized.icon ||
    normalized.label ||
    normalized.color ||
    normalized.gradient_from ||
    normalized.gradient_to ||
    normalized.text_color
  )
}

function buildGradientCss(badge: UserGroupBadgeConfig): {
  backgroundImage: string
  stops: string[]
} {
  const from =
    sanitizeHexColor(badge.gradient_from) ??
    sanitizeHexColor(badge.color) ??
    '#6366f1'
  const via = sanitizeHexColor(badge.gradient_via)
  const to = sanitizeHexColor(badge.gradient_to) ?? '#ec4899'
  const angle = normalizeGradientAngle(badge.gradient_angle)
  const stops = via ? [from, via, to] : [from, to]
  return {
    backgroundImage: `linear-gradient(${angle}deg, ${stops.join(', ')})`,
    stops,
  }
}

export type ResolvedBadgePresentation = {
  label: string
  icon?: UserGroupBadgeIcon
  style: UserGroupBadgeStyle
  isStyled: boolean
  isShimmer: boolean
  isGlow: boolean
  inlineStyle?: CSSProperties
}

type GlowCSSProperties = CSSProperties & {
  '--user-group-glow-color'?: string
}

export function resolveUserGroupBadgePresentation(
  groupName: string,
  rawBadge?: UserGroupBadgeConfig | null
): ResolvedBadgePresentation {
  const badge = normalizeBadgeConfig(rawBadge)
  const label = badge?.label || groupName

  if (!badge) {
    return {
      label,
      style: 'default',
      isStyled: false,
      isShimmer: false,
      isGlow: false,
    }
  }

  const icon = badge.icon || undefined
  const effectiveStyle = inferEffectiveBadgeStyle(badge)

  const explicitText = sanitizeHexColor(badge.text_color)

  if (effectiveStyle === 'default') {
    return {
      label,
      icon,
      style: 'default',
      isStyled: Boolean(icon || badge.label || explicitText),
      isShimmer: false,
      isGlow: false,
      inlineStyle: explicitText ? { color: explicitText } : undefined,
    }
  }

  if (effectiveStyle === 'solid') {
    const bg =
      sanitizeHexColor(badge.color) ??
      sanitizeHexColor(badge.gradient_from) ??
      '#3b82f6'
    return {
      label,
      icon,
      style: 'solid',
      isStyled: true,
      isShimmer: false,
      isGlow: false,
      inlineStyle: {
        backgroundColor: bg,
        color: explicitText ?? getContrastingTextColor([bg]),
      },
    }
  }

  if (effectiveStyle === 'outline') {
    const accent =
      sanitizeHexColor(badge.color) ??
      sanitizeHexColor(badge.gradient_from) ??
      '#64748b'
    return {
      label,
      icon,
      style: 'outline',
      isStyled: true,
      isShimmer: false,
      isGlow: false,
      inlineStyle: {
        backgroundColor: `color-mix(in srgb, ${accent} 10%, transparent)`,
        borderColor: `color-mix(in srgb, ${accent} 34%, transparent)`,
        color: explicitText ?? accent,
      },
    }
  }

  if (effectiveStyle === 'gradient') {
    const { backgroundImage, stops } = buildGradientCss(badge)
    return {
      label,
      icon,
      style: 'gradient',
      isStyled: true,
      isShimmer: false,
      isGlow: false,
      inlineStyle: {
        backgroundImage,
        color: explicitText ?? getContrastingTextColor(stops),
        boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.16)',
      },
    }
  }

  if (effectiveStyle === 'glow') {
    const hasGradientStops = Boolean(
      sanitizeHexColor(badge.gradient_from) &&
      sanitizeHexColor(badge.gradient_to)
    )
    if (hasGradientStops) {
      const { backgroundImage, stops } = buildGradientCss(badge)
      const glowColor = sanitizeHexColor(badge.color) ?? stops[0]
      const inlineStyle: GlowCSSProperties = {
        backgroundImage,
        color: explicitText ?? getContrastingTextColor(stops),
        '--user-group-glow-color': glowColor,
      }
      return {
        label,
        icon,
        style: 'glow',
        isStyled: true,
        isShimmer: false,
        isGlow: true,
        inlineStyle,
      }
    }
    const bg =
      sanitizeHexColor(badge.color) ??
      sanitizeHexColor(badge.gradient_from) ??
      '#f59e0b'
    const inlineStyle: GlowCSSProperties = {
      backgroundColor: bg,
      color: explicitText ?? getContrastingTextColor([bg]),
      '--user-group-glow-color': bg,
    }
    return {
      label,
      icon,
      style: 'glow',
      isStyled: true,
      isShimmer: false,
      isGlow: true,
      inlineStyle,
    }
  }

  // shimmer
  const { backgroundImage, stops } = buildGradientCss(badge)
  return {
    label,
    icon,
    style: 'shimmer',
    isStyled: true,
    isShimmer: true,
    isGlow: false,
    inlineStyle: {
      backgroundImage,
      color: explicitText ?? getContrastingTextColor(stops),
      boxShadow:
        '0 1px 2px rgba(0, 0, 0, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.22)',
    },
  }
}

export type ResolvedAvatarPresentation = {
  mode: UserGroupAvatarMode
  fallbackStyle: CSSProperties
  isShimmerFill: boolean
  isGlowFill: boolean
  ringStyle?: CSSProperties
  isShimmerRing: boolean
  isGlowRing: boolean
}

export function resolveUserGroupAvatarPresentation(
  rawBadge: UserGroupBadgeConfig | null | undefined,
  defaultAvatarStyle: UserAvatarStyle
): ResolvedAvatarPresentation {
  const badge = normalizeBadgeConfig(rawBadge)
  const mode: UserGroupAvatarMode = badge?.avatar_mode || 'none'
  if (!badge || mode === 'none') {
    return {
      mode: 'none',
      fallbackStyle: defaultAvatarStyle,
      isShimmerFill: false,
      isGlowFill: false,
      isShimmerRing: false,
      isGlowRing: false,
    }
  }

  const effectiveStyle = inferEffectiveBadgeStyle(badge)
  const explicitText = sanitizeHexColor(badge.text_color)

  const usesGradient =
    effectiveStyle === 'gradient' ||
    effectiveStyle === 'shimmer' ||
    (effectiveStyle === 'glow' &&
      Boolean(
        sanitizeHexColor(badge.gradient_from) &&
        sanitizeHexColor(badge.gradient_to)
      ))

  if (mode === 'fill') {
    if (usesGradient) {
      const { backgroundImage, stops } = buildGradientCss(badge)
      const glowColor = sanitizeHexColor(badge.color) ?? stops[0]
      const fallbackStyle: GlowCSSProperties = {
        backgroundImage,
        color: explicitText ?? getContrastingTextColor(stops),
        ...(effectiveStyle === 'glow'
          ? {
              '--user-group-glow-color': glowColor,
              boxShadow: `0 0 12px -1px color-mix(in srgb, ${glowColor} 65%, transparent)`,
            }
          : {}),
      }
      return {
        mode: 'fill',
        fallbackStyle,
        isShimmerFill: effectiveStyle === 'shimmer',
        isGlowFill: effectiveStyle === 'glow',
        isShimmerRing: false,
        isGlowRing: false,
      }
    }
    const bg =
      sanitizeHexColor(badge.color) ?? sanitizeHexColor(badge.gradient_from)
    if (bg) {
      const fallbackStyle: GlowCSSProperties = {
        backgroundColor: bg,
        color: explicitText ?? getContrastingTextColor([bg]),
        ...(effectiveStyle === 'glow'
          ? {
              '--user-group-glow-color': bg,
              boxShadow: `0 0 12px -1px color-mix(in srgb, ${bg} 65%, transparent)`,
            }
          : {}),
      }
      return {
        mode: 'fill',
        fallbackStyle,
        isShimmerFill: false,
        isGlowFill: effectiveStyle === 'glow',
        isShimmerRing: false,
        isGlowRing: false,
      }
    }
  }

  if (mode === 'ring') {
    if (usesGradient) {
      const { backgroundImage, stops } = buildGradientCss(badge)
      const glowColor = sanitizeHexColor(badge.color) ?? stops[0]
      const ringStyle: GlowCSSProperties = {
        backgroundImage,
        ...(effectiveStyle === 'glow'
          ? {
              '--user-group-glow-color': glowColor,
            }
          : {}),
      }
      // Harmonious deep-tinted monogram surface inside the ring so it never clashes with random username hues.
      const lastStop = stops.at(-1) ?? stops[0]
      const harmoniousFallback: CSSProperties = {
        backgroundImage: `linear-gradient(145deg, color-mix(in srgb, ${stops[0]} 24%, #18181b), color-mix(in srgb, ${lastStop} 18%, #09090b))`,
        color: '#fafafa',
      }
      return {
        mode: 'ring',
        fallbackStyle: harmoniousFallback,
        isShimmerFill: false,
        isGlowFill: false,
        ringStyle,
        isShimmerRing: effectiveStyle === 'shimmer',
        isGlowRing: effectiveStyle === 'glow',
      }
    }
    const accent =
      sanitizeHexColor(badge.color) ?? sanitizeHexColor(badge.gradient_from)
    if (accent) {
      const ringStyle: GlowCSSProperties = {
        backgroundColor: accent,
        ...(effectiveStyle === 'glow'
          ? {
              '--user-group-glow-color': accent,
            }
          : {}),
      }
      const harmoniousFallback: CSSProperties = {
        backgroundColor: `color-mix(in srgb, ${accent} 20%, #18181b)`,
        color: '#fafafa',
      }
      return {
        mode: 'ring',
        fallbackStyle: harmoniousFallback,
        isShimmerFill: false,
        isGlowFill: false,
        ringStyle,
        isShimmerRing: false,
        isGlowRing: effectiveStyle === 'glow',
      }
    }
  }

  return {
    mode: 'none',
    fallbackStyle: defaultAvatarStyle,
    isShimmerFill: false,
    isGlowFill: false,
    isShimmerRing: false,
    isGlowRing: false,
  }
}
