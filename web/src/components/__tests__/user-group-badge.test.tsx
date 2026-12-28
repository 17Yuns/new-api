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
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { UserGroupAvatar, UserGroupBadge } from '@/components/user-group-badge'
import {
  getContrastingTextColor,
  normalizeBadgeConfig,
  resolveUserGroupBadgePresentation,
} from '@/lib/user-group-badge'
import { useSystemConfigStore } from '@/stores/system-config-store'

afterEach(() => {
  useSystemConfigStore.getState().setConfig({ userGroupBadges: {} })
})

describe('UserGroupBadge', () => {
  it('renders plain text when unstyled and plainWhenUnstyled is enabled', () => {
    render(<UserGroupBadge group='default' plainWhenUnstyled />)
    const badge = screen.getByText('default')
    expect(badge).toHaveAttribute('data-slot', 'user-group-badge')
    expect(badge).toHaveAttribute('data-badge-style', 'default')
  })

  it('renders gradient and shimmer badges from system config store', () => {
    useSystemConfigStore.getState().setConfig({
      userGroupBadges: {
        vip: {
          label: 'VIP',
          icon: 'crown',
          style: 'shimmer',
          gradient_from: '#b45309',
          gradient_via: '#facc15',
          gradient_to: '#d97706',
          gradient_angle: 120,
          text_color: '#1c1917',
          avatar_mode: 'ring',
        },
      },
    })

    render(<UserGroupBadge group='vip' size='xs' plainWhenUnstyled />)
    const labelEl = screen.getByText('VIP')
    const badge = labelEl.closest('[data-slot="user-group-badge"]')
    expect(badge).not.toBeNull()
    expect(badge).toHaveAttribute('data-badge-style', 'shimmer')
    expect(badge).toHaveClass('user-group-badge-shimmer')
    expect(badge).toHaveStyle({
      backgroundImage: 'linear-gradient(120deg, #b45309, #facc15, #d97706)',
      color: 'rgb(28, 25, 23)',
    })
  })

  it('strips invalid CSS colors and falls back safely', () => {
    const normalized = normalizeBadgeConfig({
      style: 'solid',
      color: 'url(javascript:alert(1))',
      text_color: 'expression(bad)',
    })
    expect(normalized).toEqual({ style: 'solid' })

    const presentation = resolveUserGroupBadgePresentation('pro', normalized)
    expect(presentation.inlineStyle?.backgroundColor).toBe('#3b82f6')
  })

  it('picks dark text on bright colors and white text on dark colors', () => {
    expect(getContrastingTextColor(['#fde047'])).toBe('#18181b')
    expect(getContrastingTextColor(['#1e1b4b', '#312e81'])).toBe('#ffffff')
  })

  it('applies glow pulse animation class and glow CSS variable for glow badges', () => {
    render(
      <UserGroupBadge
        group='svip'
        badge={{
          icon: 'crown',
          style: 'glow',
          color: '#f59e0b',
          gradient_from: '#18181b',
          gradient_to: '#3f3f46',
          text_color: '#fbbf24',
        }}
      />
    )
    const badge = screen
      .getByText('svip')
      .closest('[data-slot="user-group-badge"]')
    expect(badge).not.toBeNull()
    expect(badge).toHaveAttribute('data-badge-style', 'glow')
    expect(badge).toHaveClass('user-group-badge-glow')
  })
})

describe('UserGroupAvatar', () => {
  it('wraps avatar in a styled ring when avatar_mode is ring', () => {
    render(
      <UserGroupAvatar
        name='admin'
        group='vip'
        badge={{
          style: 'gradient',
          gradient_from: '#2563eb',
          gradient_to: '#06b6d4',
          gradient_angle: 135,
          avatar_mode: 'ring',
        }}
      />
    )
    const ring = document.querySelector('[data-slot="user-group-avatar-ring"]')
    expect(ring).not.toBeNull()
    expect(ring).toHaveStyle({
      backgroundImage: 'linear-gradient(135deg, #2563eb, #06b6d4)',
    })
  })

  it('applies badge gradient directly to avatar fallback when avatar_mode is fill', () => {
    render(
      <UserGroupAvatar
        name='admin'
        group='svip'
        badge={{
          style: 'shimmer',
          gradient_from: '#06b6d4',
          gradient_via: '#8b5cf6',
          gradient_to: '#ec4899',
          gradient_angle: 135,
          avatar_mode: 'fill',
        }}
      />
    )
    const fallback = screen.getByText('A')
    expect(fallback).toHaveClass('user-group-badge-shimmer')
    expect(fallback).toHaveStyle({
      backgroundImage: 'linear-gradient(135deg, #06b6d4, #8b5cf6, #ec4899)',
    })
  })
})
