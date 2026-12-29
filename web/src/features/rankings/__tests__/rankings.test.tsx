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
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  MarketShareSection,
  ModelsSection,
  PulseSection,
  RankingsHero,
} from '../components'
import type { RankingsSnapshot } from '../types'

vi.mock('@visactor/react-vchart', () => ({ VChart: () => null }))
vi.mock('@tanstack/react-router', () => ({
  Link: (props: {
    children?: React.ReactNode
    className?: string
    to?: string
  }) => (
    <a href={props.to} className={props.className}>
      {props.children}
    </a>
  ),
}))

afterEach(() => {
  cleanup()
})

const sampleSnapshot: RankingsSnapshot = {
  models: [
    {
      rank: 1,
      previous_rank: 1,
      model_name: 'claude-sonnet-4-6',
      vendor: 'Anthropic',
      vendor_icon: 'Claude.Color',
      category: 'all',
      total_tokens: 9_919_203,
      share: 0.48,
      growth_pct: 23.5,
    },
    {
      rank: 2,
      previous_rank: 3,
      model_name: 'gpt-5.4',
      vendor: 'OpenAI',
      vendor_icon: 'OpenAI',
      category: 'all',
      total_tokens: 6_053_257,
      share: 0.29,
      growth_pct: -8.2,
    },
  ],
  vendors: [
    {
      rank: 1,
      vendor: 'Anthropic',
      vendor_icon: 'Claude.Color',
      total_tokens: 9_919_203,
      share: 0.62,
      growth_pct: 23.5,
      models_count: 3,
      top_model: 'claude-sonnet-4-6',
    },
    {
      rank: 2,
      vendor: 'OpenAI',
      vendor_icon: 'OpenAI',
      total_tokens: 6_053_257,
      share: 0.38,
      growth_pct: 12.1,
      models_count: 2,
      top_model: 'gpt-5.4',
    },
  ],
  top_movers: [
    {
      model_name: 'deepseek-v3',
      vendor: 'DeepSeek',
      vendor_icon: 'DeepSeek.Color',
      rank_delta: 2,
      current_rank: 5,
      growth_pct: 31.4,
    },
  ],
  top_droppers: [
    {
      model_name: 'claude-haiku-4-5',
      vendor: 'Anthropic',
      vendor_icon: 'Claude.Color',
      rank_delta: -1,
      current_rank: 7,
      growth_pct: -4.2,
    },
  ],
  models_history: {
    points: [
      {
        ts: '2026-12-24T00:00:00Z',
        label: 'Dec 24',
        model: 'claude-sonnet-4-6',
        vendor: 'Anthropic',
        tokens: 9_919_203,
      },
    ],
    models: [
      {
        name: 'claude-sonnet-4-6',
        vendor: 'Anthropic',
        total: 9_919_203,
      },
    ],
    buckets: 1,
  },
  vendor_share_history: {
    points: [
      {
        ts: '2026-12-24T00:00:00Z',
        label: 'Dec 24',
        vendor: 'Anthropic',
        share: 0.62,
        tokens: 9_919_203,
      },
    ],
    vendors: [{ name: 'Anthropic', total: 9_919_203, share: 0.62 }],
    buckets: 1,
  },
}

describe('Rankings components', () => {
  it('renders KPI snapshot cards and switches period tabs on click', async () => {
    const user = userEvent.setup()
    const onPeriodChange = vi.fn()
    render(
      <RankingsHero
        period='week'
        onPeriodChange={onPeriodChange}
        snapshot={sampleSnapshot}
      />
    )

    expect(screen.getByRole('tab', { name: 'Week' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    expect(screen.getByText('16.0M')).toBeVisible()
    expect(screen.getByText('claude-sonnet-4-6')).toBeVisible()
    expect(screen.getByText('Anthropic')).toBeVisible()

    await user.click(screen.getByRole('tab', { name: 'Month' }))
    expect(onPeriodChange).toHaveBeenCalledWith('month')
  })

  it('renders Top Models leaderboard, Market Share vendor cards with top models, and Pulse movers', () => {
    render(
      <>
        <ModelsSection
          history={sampleSnapshot.models_history}
          rows={sampleSnapshot.models}
          period='week'
        />
        <MarketShareSection
          history={sampleSnapshot.vendor_share_history}
          rows={sampleSnapshot.vendors}
          period='week'
        />
        <PulseSection
          movers={sampleSnapshot.top_movers}
          droppers={sampleSnapshot.top_droppers}
        />
      </>
    )

    expect(screen.getAllByText('claude-sonnet-4-6').length).toBeGreaterThan(1)
    expect(screen.getAllByText('9.92M').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('↑23.5%').length).toBeGreaterThan(0)
    expect(screen.getByText('↓8.2%')).toBeVisible()
    expect(screen.getByText('3 models')).toBeVisible()
    expect(screen.getByText('deepseek-v3')).toBeVisible()
    expect(screen.getByText('claude-haiku-4-5')).toBeVisible()
  })

  it('shows empty states when movers and droppers are empty', () => {
    render(<PulseSection movers={[]} droppers={[]} />)
    expect(screen.getByText('No notable climbers right now')).toBeVisible()
    expect(screen.getByText('No notable drops right now')).toBeVisible()
  })
})
