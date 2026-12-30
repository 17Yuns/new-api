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
import userEvent from '@testing-library/user-event'
import { test, expect, vi, afterEach } from 'vitest'

import { api } from '@/lib/api'

import { MiniMaxBalanceSettings } from '../dialogs/minimax-balance-settings'

afterEach(() => {
  vi.restoreAllMocks()
})

test('a saved balance key stays hidden and a new interval does not overwrite it', async () => {
  const user = userEvent.setup()
  const data = {
    success: true,
    data: {
      region: 'cn',
      configured: true,
      interval_minutes: 0,
      alert_below: null,
    },
  }
  vi.spyOn(api, 'get').mockResolvedValue({ data })
  const post = vi.spyOn(api, 'post').mockResolvedValue({ data })
  const client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <MiniMaxBalanceSettings channelId={71} />
    </QueryClientProvider>
  )
  const key = await screen.findByLabelText('MiniMax Admin Key')
  expect(key).toHaveValue('')
  await user.type(
    screen.getByLabelText('Balance check interval (minutes)'),
    '8'
  )
  await user.click(
    screen.getByRole('button', { name: 'Save balance settings' })
  )
  await waitFor(() => expect(post).toHaveBeenCalled())
  expect(post.mock.calls[0][0]).toBe('/api/channel/71/minimax/balance')
  expect(post.mock.calls[0][1]).toMatchObject({
    region: 'cn',
    interval_minutes: 8,
    admin_key: '',
  })
  await user.type(key, 'regional-test-value')
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Region' }),
    'global'
  )
  expect(key).toHaveValue('')
  expect(screen.getByText('Alert below (USD)')).toBeInTheDocument()
  await user.click(
    screen.getByRole('button', { name: 'Save balance settings' })
  )
  expect(
    await screen.findByText('Enter a MiniMax Admin Key for this region')
  ).toBeInTheDocument()
  expect(post).toHaveBeenCalledTimes(1)
  client.clear()
})
