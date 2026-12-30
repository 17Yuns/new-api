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
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'

import type { User } from '../../types'
import { UsersMutateDrawer } from '../users-mutate-drawer'
import { UsersProvider } from '../users-provider'

const target: User = {
  id: 2,
  username: 'managed-user',
  display_name: 'Managed user',
  role: 1,
  status: 1,
  quota: 0,
  used_quota: 0,
  request_count: 0,
  group: 'default',
}

function renderDrawer(currentRow?: User) {
  useAuthStore.getState().auth.setUser({ id: 1, username: 'root', role: 100 })
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/api/authz/catalog') {
      return { data: { success: true, data: { resources: [], roles: [] } } }
    }
    if (url === '/api/user_group/') {
      return {
        data: {
          success: true,
          data: [
            {
              name: 'default',
              discount_ratio: 1,
              topup_ratio: 1,
              default_pricing_group: 'default',
            },
          ],
        },
      }
    }
    return { data: { success: true, data: target } }
  })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <UsersProvider>
        <UsersMutateDrawer
          open
          onOpenChange={() => undefined}
          currentRow={currentRow}
        />
      </UsersProvider>
    </QueryClientProvider>
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  useAuthStore.getState().auth.reset()
})

it('keeps the selected user when an earlier detail request finishes last', async () => {
  useAuthStore.getState().auth.setUser({ id: 1, username: 'root', role: 100 })
  const current = {
    ...target,
    id: 3,
    username: 'next-user',
    display_name: 'Second user',
  }
  let finish!: (result: { data: { success: boolean; data: User } }) => void
  const earlier = new Promise<{ data: { success: boolean; data: User } }>(
    (resolve) => {
      finish = resolve
    }
  )
  const get = vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/api/user/2') return earlier
    if (url === '/api/user/3') return { data: { success: true, data: current } }
    return {
      data: {
        success: true,
        data: url === '/api/authz/catalog' ? { resources: [], roles: [] } : [],
      },
    }
  })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const drawer = (row: User) => (
    <QueryClientProvider client={client}>
      <UsersProvider>
        <UsersMutateDrawer
          open
          onOpenChange={() => undefined}
          currentRow={row}
        />
      </UsersProvider>
    </QueryClientProvider>
  )
  const { rerender } = render(drawer(target))
  await waitFor(() => expect(get).toHaveBeenCalledWith('/api/user/2'))
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  rerender(drawer(current))
  expect(await screen.findByDisplayValue('next-user')).toBeVisible()
  await act(async () => {
    finish({ data: { success: true, data: target } })
    await earlier
  })
  expect(screen.getByDisplayValue('next-user')).toBeVisible()
  expect(screen.queryByDisplayValue(target.username)).toBeNull()
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()
})

it('editing a user shows password strength only after a new password is typed', async () => {
  const user = userEvent.setup()
  renderDrawer(target)
  const password = await screen.findByLabelText('Password')
  expect(
    screen.queryByRole('meter', { name: 'Password strength' })
  ).not.toBeInTheDocument()
  expect(password.getAttribute('aria-describedby')).not.toContain(
    'user-password-strength'
  )

  await user.type(password, 'new password')

  expect(
    screen.getByRole('meter', { name: 'Password strength' })
  ).toBeInTheDocument()
  expect(password.getAttribute('aria-describedby')).toContain(
    'user-password-strength'
  )
})

it('creating a user shows the password requirement before anything is typed', async () => {
  renderDrawer()
  const password = await screen.findByLabelText('Password')

  expect(password).toHaveAccessibleDescription(
    expect.stringContaining('8–128 characters')
  )
})
