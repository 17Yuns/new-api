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
import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ModelLogo } from '../model-logo'

vi.mock('@/lib/lobe-icon', () => ({
  getLobeIcon: (iconName: string, size?: number) => (
    <span data-testid='lobe-icon' data-icon={iconName} data-size={size} />
  ),
}))

describe('ModelLogo', () => {
  it('renders the matched provider logo for known model families', () => {
    const { container, getByTestId } = render(
      <ModelLogo modelName='claude-sonnet-4-6' framed />
    )

    const wrapper = container.querySelector('[data-slot="model-logo"]')
    const icon = getByTestId('lobe-icon')

    expect(wrapper?.getAttribute('title')).toBe('Claude')
    expect(icon.getAttribute('data-icon')).toBe('Claude.Color')
    expect(icon.getAttribute('data-size')).toBe('15')
  })

  it('falls back to a colored dot for unknown models when fallbackColor is set', () => {
    const { container, queryByTestId } = render(
      <ModelLogo
        modelName='custom-private-model'
        fallbackColor='#D97757'
        framed
      />
    )

    expect(queryByTestId('lobe-icon')).toBeNull()
    const dot = container.querySelector('[data-slot="model-logo-dot"]')
    expect(dot).not.toBeNull()
    expect(dot?.getAttribute('style')).toContain('background-color')
  })

  it('falls back to an uppercase monogram when unknown model has no fallbackColor', () => {
    const { container, queryByTestId } = render(
      <ModelLogo modelName='custom-private-model' />
    )

    expect(queryByTestId('lobe-icon')).toBeNull()
    const monogram = container.querySelector(
      '[data-slot="model-logo-monogram"]'
    )
    expect(monogram?.textContent).toBe('C')
  })
})
