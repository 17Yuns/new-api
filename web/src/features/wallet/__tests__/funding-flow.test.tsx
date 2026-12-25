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
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { formatQuota } from '@/lib/format'

import { FundingFlowCard } from '../components/funding-flow-card'

function renderFlow() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <FundingFlowCard />
    </QueryClientProvider>
  )
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('marks only confirmed wallet refunds as credits to the wallet', async () => {
  const items = ['wallet', 'subscription', undefined].map((source, index) => ({
    id: index + 1,
    type: 6,
    quota: (index + 1) * 500000,
    created_at: 123,
    other: JSON.stringify({ billing_source: source }),
  }))
  const get = vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, data: { items, total: 3 } },
  })
  renderFlow()
  expect(await screen.findByText('Subscription')).toBeVisible()
  expect(get).toHaveBeenCalledWith(expect.stringContaining('scope=billing'))
  expect(screen.getByText(`+${formatQuota(500000)}`)).toBeVisible()
  expect(screen.getByText(formatQuota(1000000))).toBeVisible()
  expect(screen.getByText(formatQuota(1500000))).toBeVisible()
})

it('keeps the recorded amount for a balance adjustment without adding a credit sign', async () => {
  const adjustment = {
    id: 1,
    type: 1,
    quota: 500000,
    created_at: 123,
    other: JSON.stringify({
      op: { action: 'user.quota_subtract', params: { quota: 500000 } },
    }),
  }
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, data: { items: [adjustment], total: 1 } },
  })
  renderFlow()
  expect(await screen.findByText('Balance')).toBeVisible()
  expect(screen.getByText(formatQuota(500000))).toBeVisible()
  expect(screen.queryByText(`+${formatQuota(500000)}`)).not.toBeInTheDocument()
})

it('offers a retry on a failed query and shows the empty state only after success', async () => {
  const user = userEvent.setup()
  vi.spyOn(api, 'get')
    .mockResolvedValueOnce({ data: { success: false, message: 'unavailable' } })
    .mockResolvedValueOnce({
      data: { success: true, data: { items: [], total: 0 } },
    })
  renderFlow()
  expect(await screen.findByText('Failed to load logs')).toBeVisible()
  expect(screen.queryByText('No funding records yet')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('No funding records yet')).toBeVisible()
})
