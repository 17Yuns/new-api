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
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { STATUS_QUERY_KEY, type StatusData } from '@/lib/status-query'

import { ApiEndpointsPanel } from '../api-endpoints-panel'

let client: QueryClient

beforeEach(() => {
  localStorage.clear()
  client = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false } },
  })
})

afterEach(() => {
  cleanup()
  client.clear()
  localStorage.clear()
})

function renderAddresses(status: StatusData) {
  client.setQueryData(STATUS_QUERY_KEY, status)
  return render(
    <QueryClientProvider client={client}>
      <ApiEndpointsPanel />
    </QueryClientProvider>
  )
}

it('skips malformed cached addresses and keeps valid routes available', async () => {
  renderAddresses({
    api_info: [
      null,
      { route: {}, url: 'https://bad.invalid' },
      {
        route: 'Usable',
        url: 'https://api.example.com',
        description: '',
        color: 'blue',
      },
    ],
  })
  expect(screen.getByText('Usable')).toBeVisible()
  expect(screen.getAllByRole('listitem')).toHaveLength(1)
  act(() => {
    client.setQueryData(STATUS_QUERY_KEY, { api_info: '[]' })
  })
  expect(await screen.findByText(window.location.origin)).toBeVisible()
})

it('shows every configured route immediately without opening a dropdown and copies only the chosen URL', async () => {
  const user = userEvent.setup()
  const writeText = vi.spyOn(navigator.clipboard, 'writeText')
  renderAddresses({
    server_address: 'https://console.example.com',
    api_info_enabled: true,
    api_info: [
      {
        route: 'Global',
        description: 'Worldwide access',
        url: 'https://api.example.com/v1',
        color: 'blue',
      },
      {
        route: 'Asia',
        description: 'Regional access',
        url: 'https://asia.example.com/gateway/v1/',
        color: 'green',
      },
    ],
  })

  const section = screen.getByRole('region', { name: 'API Addresses' })
  const rows = within(section).getAllByRole('listitem')
  expect(rows).toHaveLength(2)
  expect(rows[0]).toHaveTextContent('Global')
  expect(rows[0]).toHaveTextContent('Worldwide access')
  expect(within(rows[0]).getByText('https://api.example.com/v1')).toBeVisible()
  expect(rows[1]).toHaveTextContent('Asia')
  expect(rows[1]).toHaveTextContent('Regional access')
  expect(
    within(rows[1]).getByText('https://asia.example.com/gateway/v1/')
  ).toBeVisible()
  expect(writeText).not.toHaveBeenCalled()

  await user.click(
    within(rows[1]).getByRole('button', {
      name: 'Copy API URL: https://asia.example.com/gateway/v1/',
    })
  )
  expect(writeText).toHaveBeenCalledWith('https://asia.example.com/gateway/v1/')
  expect(
    await within(rows[1]).findByRole('button', { name: 'Copied' })
  ).toBeVisible()
  expect(
    within(rows[0]).getByRole('button', {
      name: 'Copy API URL: https://api.example.com/v1',
    })
  ).toBeVisible()
})

it.each([
  {
    status: {
      api_info: [],
      server_address: 'https://gateway.example.com/proxy/',
    },
    label: 'Default API address',
    url: 'https://gateway.example.com/proxy/',
  },
  {
    status: { api_info: [] },
    label: 'Current domain',
    url: window.location.origin,
  },
  {
    status: {
      api_info_enabled: false,
      api_info: [
        {
          route: 'Hidden',
          description: 'Disabled address',
          url: 'https://hidden.example.com',
          color: 'blue',
        },
      ],
      server_address: 'https://gateway.example.com',
    },
    label: 'Default API address',
    url: 'https://gateway.example.com',
  },
])(
  'shows and copies the fallback $label inline when no configured routes are available',
  async ({ status, label, url }) => {
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText')
    renderAddresses(status)

    const section = screen.getByRole('region', { name: 'API Addresses' })
    expect(within(section).getAllByRole('listitem')).toHaveLength(1)
    expect(within(section).getByText(label)).toBeVisible()
    expect(within(section).getByText(url)).toBeVisible()

    const copy = within(section).getByRole('button', {
      name: `Copy API URL: ${url}`,
    })
    await user.click(copy)
    expect(writeText).toHaveBeenCalledWith(url)
  }
)

it('keeps long addresses readable without truncation and updates when configuration changes', async () => {
  const user = userEvent.setup()
  const url =
    'https://regional-api-gateway.example.com/organization/production/openai-compatible/v1/'
  renderAddresses({
    api_info: [
      {
        route: 'Regional gateway',
        description: 'Regional production gateway',
        url,
        color: 'blue',
      },
    ],
  })

  const section = screen.getByRole('region', { name: 'API Addresses' })
  expect(within(section).getByText(url)).toHaveClass('break-all')
  expect(within(section).getByText(url)).not.toHaveClass('truncate')

  act(() => {
    client.setQueryData(STATUS_QUERY_KEY, {
      api_info: [
        {
          route: 'Replacement',
          description: 'Updated gateway',
          url: 'https://new.example.com',
          color: 'blue',
        },
      ],
    })
  })
  expect(
    await within(section).findByText('https://new.example.com')
  ).toBeVisible()
  expect(within(section).queryByText(url)).not.toBeInTheDocument()
  await user.click(
    within(section).getByRole('button', {
      name: 'Copy API URL: https://new.example.com',
    })
  )
  expect(await navigator.clipboard.readText()).toBe('https://new.example.com')
})

it('shows the first 6 routes directly and expands/collapses overflow routes when more than 6 are configured', async () => {
  const user = userEvent.setup()
  renderAddresses({
    api_info_enabled: true,
    api_info: Array.from({ length: 8 }, (_, index) => ({
      route: `Route ${index + 1}`,
      description: `Optimized line ${index + 1}`,
      url: `https://route-${index + 1}.example.com`,
      color: 'blue',
    })),
  })

  const section = screen.getByRole('region', { name: 'API Addresses' })
  expect(within(section).getAllByRole('listitem')).toHaveLength(6)

  const expandBtn = within(section).getByRole('button', { name: /Expand/ })
  await user.click(expandBtn)
  expect(within(section).getAllByRole('listitem')).toHaveLength(8)

  const collapseBtn = within(section).getByRole('button', { name: 'Collapse' })
  await user.click(collapseBtn)
  expect(within(section).getAllByRole('listitem')).toHaveLength(6)
})
