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
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

import { channelSchema } from '../../types'
import {
  ChannelActivityCell,
  ChannelActivityProvider,
} from '../channel-activity'

const channel = channelSchema.parse({
  id: 23,
  name: 'Test provider',
  type: 1,
  key: '',
  status: 1,
  setting: '{"concurrency_limit":5}',
  created_time: 0,
  test_time: 0,
  response_time: 0,
  balance_updated_time: 0,
})

afterEach(() => {
  vi.restoreAllMocks()
  useAuthStore.getState().auth.reset()
})

it('keeps the selected activity dialog open when the table switches layouts without disclosing a hidden channel name', async () => {
  useAuthStore
    .getState()
    .auth.setUser({ id: 7, username: 'reader', role: ROLE.ADMIN })
  vi.spyOn(api, 'get').mockResolvedValue({
    data: {
      success: true,
      data: {
        dropped: 0,
        channels: {
          23: {
            active: 2,
            started: 9,
            succeeded: 5,
            failed: 2,
            cancelled: 0,
            rejected: 1,
            retries: 1,
            duration_ms: 700,
            response_bytes: 1500,
          },
        },
      },
    },
  })
  const client = new QueryClient()
  const page = (visible: boolean) => (
    <QueryClientProvider client={client}>
      <ChannelActivityProvider>
        {visible && <ChannelActivityCell channel={channel} showName={false} />}
      </ChannelActivityProvider>
    </QueryClientProvider>
  )
  const user = userEvent.setup()
  const view = render(page(true))
  expect(await screen.findByText('9 RPM')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Live activity' }))
  expect(await screen.findByText('100 ms')).toBeVisible()
  view.rerender(page(false))
  expect(screen.getByRole('dialog')).toHaveTextContent('2 / 5')
  expect(screen.queryByText(channel.name)).not.toBeInTheDocument()
  expect(screen.queryByText('Request traces')).not.toBeInTheDocument()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  view.unmount()
  client.clear()
})
