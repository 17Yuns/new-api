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
import {
  Award,
  Crown,
  Flame,
  Gem,
  Medal,
  Rocket,
  Shield,
  Sparkles,
  Star,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { useMemo } from 'react'

import { GroupBadge } from '@/components/group-badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { useUserGroupBadge } from '@/hooks/use-user-group-badges'
import { getUserAvatarFallback, getUserAvatarStyle } from '@/lib/avatar'
import {
  resolveUserGroupAvatarPresentation,
  resolveUserGroupBadgePresentation,
  type UserGroupBadgeConfig,
  type UserGroupBadgeIcon,
} from '@/lib/user-group-badge'
import { cn } from '@/lib/utils'

const BADGE_ICON_MAP: Record<UserGroupBadgeIcon, LucideIcon> = {
  crown: Crown,
  gem: Gem,
  sparkles: Sparkles,
  flame: Flame,
  star: Star,
  shield: Shield,
  zap: Zap,
  award: Award,
  rocket: Rocket,
  medal: Medal,
}

export function UserGroupBadgeIconGlyph(props: {
  icon: UserGroupBadgeIcon
  className?: string
}) {
  const IconComponent = BADGE_ICON_MAP[props.icon]
  return (
    <IconComponent
      className={props.className}
      strokeWidth={2}
      aria-hidden='true'
    />
  )
}

const badgeSizeClasses = {
  xs: 'h-[17px] gap-1 rounded-[5px] px-1.5 text-[10px] leading-none font-medium tracking-[0.02em] tabular-nums',
  sm: 'h-5 gap-1 rounded-md px-1.5 text-[11px] leading-none font-medium tracking-[0.015em] tabular-nums',
  md: 'h-6 gap-1.5 rounded-md px-2 text-xs leading-none font-medium tracking-[0.015em] tabular-nums',
} as const

const iconSizeClasses = {
  xs: 'size-2.5 shrink-0',
  sm: 'size-3 shrink-0',
  md: 'size-3.5 shrink-0',
} as const

export type UserGroupBadgeProps = {
  group?: string | null
  /** Explicit badge config (overrides global status lookup — useful in live previews). */
  badge?: UserGroupBadgeConfig | null
  size?: 'xs' | 'sm' | 'md'
  /** Render plain muted text when the group has no custom badge configured. */
  plainWhenUnstyled?: boolean
  className?: string
}

export function UserGroupBadge(props: UserGroupBadgeProps) {
  const size = props.size ?? 'sm'
  const groupName = props.group?.trim() ?? ''
  const storeBadge = useUserGroupBadge(
    props.badge === undefined ? groupName : null
  )
  const resolvedBadge = props.badge === undefined ? storeBadge : props.badge

  const presentation = useMemo(
    () => resolveUserGroupBadgePresentation(groupName, resolvedBadge),
    [groupName, resolvedBadge]
  )

  if (!groupName && !presentation.label) {
    return null
  }

  if (!presentation.isStyled) {
    if (props.plainWhenUnstyled) {
      return (
        <span
          data-slot='user-group-badge'
          data-badge-style='default'
          className={cn(
            'text-muted-foreground inline-block max-w-full truncate',
            props.className
          )}
        >
          {presentation.label}
        </span>
      )
    }
    return (
      <GroupBadge
        group={groupName}
        label={presentation.label !== groupName ? presentation.label : undefined}
        className={cn('font-normal', props.className)}
      />
    )
  }

  return (
    <span
      data-slot='user-group-badge'
      data-badge-style={presentation.style}
      title={groupName || presentation.label}
      style={presentation.inlineStyle}
      className={cn(
        'inline-flex w-fit max-w-full min-w-0 shrink-0 items-center whitespace-nowrap select-none',
        badgeSizeClasses[size],
        presentation.style === 'outline' && 'border',
        presentation.style === 'default' &&
          'bg-muted/70 text-foreground border-border/60 border',
        (presentation.style === 'solid' ||
          presentation.style === 'gradient' ||
          presentation.style === 'shimmer') &&
          'ring-1 ring-white/20 ring-inset',
        presentation.isShimmer && 'user-group-badge-shimmer',
        presentation.isGlow && 'user-group-badge-glow',
        props.className
      )}
    >
      {presentation.icon && (
        <UserGroupBadgeIconGlyph
          icon={presentation.icon}
          className={iconSizeClasses[size]}
        />
      )}
      <span className='min-w-0 truncate leading-normal'>
        {presentation.label}
      </span>
    </span>
  )
}

export type UserGroupAvatarProps = {
  name: string
  group?: string | null
  badge?: UserGroupBadgeConfig | null
  className?: string
  fallbackClassName?: string
  ringClassName?: string
  gapClassName?: string
  size?: 'default' | 'sm' | 'lg'
}

export function UserGroupAvatar(props: UserGroupAvatarProps) {
  const storeBadge = useUserGroupBadge(
    props.badge === undefined ? props.group : null
  )
  const resolvedBadge = props.badge === undefined ? storeBadge : props.badge
  const defaultStyle = useMemo(
    () => getUserAvatarStyle(props.name),
    [props.name]
  )
  const avatarFallback = getUserAvatarFallback(props.name)

  const presentation = useMemo(
    () => resolveUserGroupAvatarPresentation(resolvedBadge, defaultStyle),
    [resolvedBadge, defaultStyle]
  )

  const avatarElement = (
    <Avatar size={props.size} className={props.className}>
      <AvatarFallback
        className={cn(
          'font-semibold text-white',
          presentation.isShimmerFill && 'user-group-badge-shimmer',
          presentation.isGlowFill && 'user-group-badge-glow',
          props.fallbackClassName
        )}
        style={presentation.fallbackStyle}
      >
        {avatarFallback}
      </AvatarFallback>
    </Avatar>
  )

  if (presentation.mode === 'ring' && presentation.ringStyle) {
    return (
      <span
        data-slot='user-group-avatar-ring'
        style={presentation.ringStyle}
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-[10px] p-[1.5px]',
          presentation.isShimmerRing && 'user-group-ring-shimmer',
          props.ringClassName
        )}
      >
        <span
          className={cn(
            'bg-background inline-flex rounded-[8.5px] p-[1.5px]',
            props.gapClassName
          )}
        >
          {avatarElement}
        </span>
      </span>
    )
  }

  return avatarElement
}
