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
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { Route } from '@/routes/_authenticated/usage-logs/$section'

type LogsBeforeLoad = (context: {
  params: { section: string }
  search: { type?: string[] }
}) => void

const getAnimationsDescriptor = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'getAnimations'
)

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'getAnimations', {
    configurable: true,
    value: () => [],
  })
})

afterAll(() => {
  if (getAnimationsDescriptor) {
    Object.defineProperty(
      HTMLElement.prototype,
      'getAnimations',
      getAnimationsDescriptor
    )
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations')
  }
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function renderMediaLogs(
  initialEntry: string,
  items: Record<string, unknown>[] = []
) {
  const get = vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, data: { items, total: items.length } },
  })
  const root = createRootRoute()
  const auth = createRoute({ getParentRoute: () => root, id: '_authenticated' })
  const logs = createRoute({
    getParentRoute: () => auth,
    path: '/usage-logs/$section',
    component: Route.options.component,
    validateSearch: Route.options.validateSearch,
    beforeLoad: Route.options.beforeLoad as LogsBeforeLoad,
  })
  const router = createRouter({
    routeTree: root.addChildren([auth.addChildren([logs])]),
    history: createMemoryHistory({
      initialEntries: [initialEntry],
    }),
  })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  client.setQueryData(['status'], { SidebarModulesAdmin: '' })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  return { get, router }
}

it('keeps legacy submitted bookmarks filtered to the displayed queue', async () => {
  const { get } = renderMediaLogs('/usage-logs/task?status=SUBMITTED')
  expect(
    await screen.findByRole('combobox', { name: 'Status' })
  ).toHaveTextContent('Queued')
  await waitFor(() =>
    expect(get).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/task\/self\?.*status=QUEUED%2CSUBMITTED/)
    )
  )
})

it('redirects legacy /usage-logs/drawing bookmarks into unified Media Tasks without a MjProxy sub-tab', async () => {
  const { get, router } = renderMediaLogs(
    '/usage-logs/drawing?filter=mj-original',
    [
      {
        id: 11,
        user_id: 1,
        platform: 'mj',
        task_id: 'mj-original',
        action: 'IMAGINE',
        media_type: 'image',
        channel_id: 0,
        group: '',
        quota: 0,
        submit_time: 1_700_001_100,
        finish_time: 1_700_001_120,
        progress: '100%',
        status: 'SUCCESS',
        source: 'mjproxy',
        image_url: '/mj/image/mj-original',
        prompt: 'midnight mountain lake',
        prompt_en: 'midnight mountain lake EN',
      },
    ]
  )
  await waitFor(() => {
    expect(router.state.location.pathname).toBe('/usage-logs/task')
    expect(get).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/task\/self\?.*task_id=mj-original/)
    )
  })
  expect(screen.queryByRole('tab', { name: 'MjProxy' })).not.toBeInTheDocument()

  const user = userEvent.setup()
  const previewButtons = await screen.findAllByRole('button', {
    name: 'Preview',
  })
  await user.click(previewButtons[0])
  expect(await screen.findByText('Image Preview')).toBeInTheDocument()
  expect(get).not.toHaveBeenCalledWith(expect.stringMatching(/\/artifacts/))

  await user.keyboard('{Escape}')
  const detailsButtons = await screen.findAllByRole('button', {
    name: 'View details',
  })
  await user.click(detailsButtons[0])
  expect(
    await screen.findByText('midnight mountain lake EN')
  ).toBeInTheDocument()
})
