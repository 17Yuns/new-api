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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import {
  DEFAULT_CURRENCY_CONFIG,
  useSystemConfigStore,
} from '@/stores/system-config-store'

import { GroupPromotionCard } from '../components/group-promotion-card'

const clients: QueryClient[] = []

function renderCard(onPromoted?: () => void) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  clients.push(client)
  return render(
    <QueryClientProvider client={client}>
      <GroupPromotionCard onPromoted={onPromoted} />
    </QueryClientProvider>
  )
}

afterEach(() => {
  clients.splice(0).forEach((c) => c.clear())
  useSystemConfigStore
    .getState()
    .setConfig({ currency: { ...DEFAULT_CURRENCY_CONFIG } })
  vi.restoreAllMocks()
})

describe('GroupPromotionCard', () => {
  it('renders nothing when no auto-promotion tiers exist', async () => {
    vi.spyOn(api, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          current_group: 'default',
          promoted: false,
          metrics: {
            used_quota_usd: 0,
            topup_amount: 0,
            request_count: 0,
            aff_count: 0,
          },
          tiers: [],
        },
      },
    })

    const { container } = renderCard()
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1))
    expect(container.firstChild).toBeNull()
  })

  it('displays tier progress bars and notifies parent when newly promoted', async () => {
    const onPromoted = vi.fn()
    vi.spyOn(api, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          current_group: 'silver',
          promoted: true,
          metrics: {
            used_quota_usd: 50,
            topup_amount: 40,
            request_count: 25,
            aff_count: 1,
          },
          tiers: [
            {
              name: 'silver',
              description: 'Silver member',
              discount_ratio: 0.9,
              topup_ratio: 1,
              badge: {
                label: 'Silver',
                style: 'solid',
                color: '#64748b',
              },
              auto_promote: {
                enabled: true,
                priority: 10,
                match_mode: 'all',
                min_used_quota: 20,
              },
              eligible_from_current: false,
              qualified: true,
            },
            {
              name: 'vip',
              description: 'VIP member',
              discount_ratio: 0.8,
              topup_ratio: 1,
              badge: {
                label: 'VIP',
                icon: 'crown',
                style: 'gradient',
                gradient_from: '#f59e0b',
                gradient_to: '#ef4444',
                gradient_angle: 135,
              },
              auto_promote: {
                enabled: true,
                priority: 20,
                match_mode: 'any',
                min_used_quota: 100,
                min_topup_amount: 80,
              },
              eligible_from_current: true,
              qualified: false,
            },
          ],
        },
      },
    })

    renderCard(onPromoted)

    expect(
      await screen.findByText('Membership Tier Progress')
    ).toBeInTheDocument()
    expect(screen.getByText('Current tier')).toBeInTheDocument()
    expect(screen.getByText('Meet any condition')).toBeInTheDocument()
    expect(screen.getByText('VIP')).toBeInTheDocument()
    expect(screen.getByText('0.8x')).toBeInTheDocument()
    expect(onPromoted).toHaveBeenCalledTimes(1)
  })

  it('formats cumulative spend and top-up thresholds in configured CNY currency', async () => {
    useSystemConfigStore.getState().setConfig({
      currency: {
        ...DEFAULT_CURRENCY_CONFIG,
        quotaDisplayType: 'CNY',
        usdExchangeRate: 7,
      },
    })

    vi.spyOn(api, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          current_group: 'default',
          promoted: false,
          metrics: {
            used_quota_usd: 10,
            topup_amount: 20,
            request_count: 5,
            aff_count: 0,
          },
          tiers: [
            {
              name: 'vip',
              discount_ratio: 0.8,
              topup_ratio: 1,
              auto_promote: {
                enabled: true,
                priority: 10,
                match_mode: 'all',
                min_used_quota: 100,
                min_topup_amount: 50,
              },
              eligible_from_current: true,
              qualified: false,
            },
          ],
        },
      },
    })

    renderCard()

    expect(await screen.findByText('¥70')).toBeInTheDocument()
    expect(screen.getByText(/\/ ¥700/)).toBeInTheDocument()
    expect(screen.getByText('¥140')).toBeInTheDocument()
    expect(screen.getByText(/\/ ¥350/)).toBeInTheDocument()
  })
})
