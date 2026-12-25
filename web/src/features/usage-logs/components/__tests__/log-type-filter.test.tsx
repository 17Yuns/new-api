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
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { getCoreRowModel, useReactTable } from '@tanstack/react-table'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { Route as usageRoute } from '@/routes/_authenticated/usage-logs/$section'

import { CommonLogsFilterBar } from '../common-logs-filter-bar'
import { UsageLogsProvider } from '../usage-logs-provider'

function FilterFixture() {
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: [],
    columns: [],
    getCoreRowModel: getCoreRowModel(),
  })
  return (
    <UsageLogsProvider>
      <CommonLogsFilterBar table={table} />
    </UsageLogsProvider>
  )
}

async function renderFilter(initialEntry = '/usage-logs/common') {
  vi.spyOn(api, 'get').mockImplementation(async (url) => ({
    data: {
      success: true,
      data: url === '/api/user/self/groups' ? {} : { quota: 0, rpm: 0, tpm: 0 },
    },
  }))
  const root = createRootRoute()
  const auth = createRoute({ getParentRoute: () => root, id: '_authenticated' })
  const logs = createRoute({
    getParentRoute: () => auth,
    path: '/usage-logs/$section',
    component: FilterFixture,
    validateSearch: usageRoute.options.validateSearch,
  })
  const router = createRouter({
    routeTree: root.addChildren([auth.addChildren([logs])]),
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  await screen.findByRole('combobox', { name: 'Type' })
  return router
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it.each(['1', '%5B%221%22%5D'])(
  'drops retired log type %s from bookmarked model searches',
  async (type) => {
    const router = await renderFilter(`/usage-logs/common?type=${type}`)
    expect(router.state.matches.at(-1)?.search).toMatchObject({ type: [] })
    expect(screen.getByText('All Types')).toBeVisible()
  }
)

it.each([
  ['%5B%226%22%5D', 'Refund'],
  ['5', 'Error'],
])('keeps consumption stats off type %s searches', async (type, label) => {
  await renderFilter(`/usage-logs/common?type=${type}`)
  expect(screen.getByText(label)).toBeVisible()
  expect(screen.queryByText('RPM')).not.toBeInTheDocument()
  expect(
    vi.mocked(api.get).mock.calls.some(([url]) => url.includes('/stat?'))
  ).toBe(false)
})

it('shows only model invocation log types and excludes funding and retired audit types', async () => {
  const router = await renderFilter()
  await userEvent.click(screen.getByRole('combobox', { name: 'Type' }))

  const options = screen
    .getAllByRole('option')
    .map((option) => option.textContent?.trim())
  expect(options).toEqual(['All Types', 'Consume', 'Error', 'Refund'])

  for (const excluded of ['Top-up', 'System', 'Manage', 'Login']) {
    expect(
      screen.queryByRole('option', { name: new RegExp(`^${excluded}`) })
    ).not.toBeInTheDocument()
  }

  await userEvent.click(screen.getByRole('option', { name: 'Consume' }))
  await userEvent.click(screen.getByRole('button', { name: 'Search' }))
  await waitFor(() =>
    expect(router.state.location.search).toMatchObject({ type: ['2'], page: 1 })
  )

  await userEvent.click(screen.getByRole('combobox', { name: 'Type' }))
  await userEvent.click(screen.getByRole('option', { name: 'Refund' }))
  await userEvent.click(screen.getByRole('button', { name: 'Search' }))
  await waitFor(() =>
    expect(router.state.location.search).toMatchObject({ type: ['6'], page: 1 })
  )
})
