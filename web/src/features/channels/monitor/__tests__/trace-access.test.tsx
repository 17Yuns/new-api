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
import { afterEach, beforeEach, it, expect, vi } from 'vitest'

import { api } from '@/lib/api'
import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

import { TraceTrigger } from '../trace-trigger'

const endpoint = '/api/channel/traces'
const traceId = 'req-62'
const authorization = 'test-browser-grant'
const root = { id: 7, role: ROLE.SUPER_ADMIN, username: 'reader' }
const detail = {
  request_id: traceId,
  user_id: 9,
  token_id: 11,
  model: 'chat',
  route: 'POST /v1/chat/completions',
  started_ms: 400,
  updated_ms: 1100,
  finished_ms: 1100,
  first_byte_ms: 12,
  http_status: 200,
  status: 'success',
  stream: false,
  request_bytes: 32,
  response_bytes: 80,
  redacted: false,
  attempts: [],
  payload_status: 'available',
  payload: {
    request_headers: { Authorization: ['[filtered]'] },
    response_headers: {},
    request_body: '{"input":"private prompt"}',
    response_body: '{"text":"private reply"}',
  },
}

let client: QueryClient

beforeEach(() => {
  client = new QueryClient()
  useAuthStore.getState().auth.setBundle({
    access_token: 'dashboard',
    access_expires_at: 100000,
    token_type: 'Bearer',
    user: root,
    session: {
      sid: 'test-session',
      current: true,
      login_method: 'password',
      ip: '127.0.0.1',
      user_agent: 'test',
      created_at: 1,
      last_active_at: 1,
      expires_at: 100000,
    },
  })
})

afterEach(() => {
  client.clear()
  vi.restoreAllMocks()
  useAuthStore.getState().auth.reset()
})

function traceServer() {
  const get = vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/api/verify/methods') {
      return {
        data: {
          success: true,
          data: {
            scope: 'channel.trace.read',
            methods: [{ method: '2fa', available: true }],
            oauth_providers: [],
            password_encryption_enabled: false,
          },
        },
      }
    }
    if (url === `${endpoint}/${traceId}`) {
      return { data: { success: true, data: detail } }
    }
    throw new Error(`Unexpected GET ${url}`)
  })
  const post = vi.spyOn(api, 'post').mockImplementation(async (url) => {
    if (url === '/api/verify') {
      return {
        data: {
          success: true,
          data: {
            scope: 'channel.trace.read',
            proof_token: 'one-time-read',
            method: '2fa',
            expires_at: Math.floor(Date.now() / 1000) + 60,
          },
        },
      }
    }
    if (url === `${endpoint}/session`) {
      return {
        data: {
          success: true,
          data: { access: authorization, expires_ms: Date.now() + 300000 },
        },
      }
    }
    if (url === `${endpoint}/close`) return { data: { success: true } }
    throw new Error(`Unexpected POST ${url}`)
  })
  return { get, post }
}

async function verifyAccess(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'View request trace' }))
  await user.type(
    await screen.findByLabelText('Authenticator code or backup code'),
    '123456'
  )
  await user.click(screen.getByRole('button', { name: 'Verify' }))
}

it.each([ROLE.USER, ROLE.ADMIN])(
  'hides trace actions for role %s without requesting a grant',
  (role) => {
    useAuthStore.getState().auth.setUser({ ...root, role })
    const { get, post } = traceServer()
    render(<TraceTrigger requestId={traceId} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(get).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
  }
)

it('requires a browser session even for a root account', () => {
  useAuthStore.getState().auth.reset()
  useAuthStore.getState().auth.setUser(root)
  render(<TraceTrigger />)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

it.each(['close', 'downgrade'] as const)(
  'discards private details and releases access on %s',
  async (reason) => {
    const user = userEvent.setup()
    const { get, post } = traceServer()
    render(
      <QueryClientProvider client={client}>
        <TraceTrigger requestId={traceId} />
      </QueryClientProvider>
    )
    expect(get).not.toHaveBeenCalled()
    await verifyAccess(user)
    expect(
      await screen.findByText(/private prompt/, {}, { timeout: 5000 })
    ).toBeVisible()
    expect(screen.getByText(/private reply/)).toBeVisible()
    expect(post).toHaveBeenCalledWith(
      `${endpoint}/session`,
      undefined,
      expect.objectContaining({
        headers: { 'X-Security-Proof': 'one-time-read' },
      })
    )
    expect(get).toHaveBeenCalledWith(
      `${endpoint}/${traceId}`,
      expect.objectContaining({
        headers: { 'X-Trace-Access': authorization },
        disableDuplicate: true,
      })
    )
    expect(
      JSON.stringify(
        client
          .getQueryCache()
          .getAll()
          .map((q) => q.queryKey)
      )
    ).not.toContain(authorization)
    if (reason === 'close') await user.keyboard('{Escape}')
    else {
      act(() =>
        useAuthStore.getState().auth.setUser({ ...root, role: ROLE.ADMIN })
      )
    }
    await waitFor(() =>
      expect(screen.queryByText(/private prompt/)).not.toBeInTheDocument()
    )
    expect(post).toHaveBeenCalledWith(
      `${endpoint}/close`,
      undefined,
      expect.objectContaining({ headers: { 'X-Trace-Access': authorization } })
    )
    await waitFor(() =>
      expect(client.getQueriesData({ queryKey: ['relay-traces'] })).toEqual([])
    )
  }
)

it('closes the dialog after a server rejection without showing the previous result', async () => {
  const user = userEvent.setup()
  const { get, post } = traceServer()
  render(
    <QueryClientProvider client={client}>
      <TraceTrigger requestId={traceId} />
    </QueryClientProvider>
  )
  await verifyAccess(user)
  expect(await screen.findByText(/private reply/)).toBeVisible()
  get.mockRejectedValueOnce({
    isAxiosError: true,
    response: { status: 403, data: { code: 'SECURITY_PROOF_EXPIRED' } },
  })
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['relay-traces'] })
  })
  await waitFor(() =>
    expect(screen.queryByText(/private reply/)).not.toBeInTheDocument()
  )
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  )
  expect(post).toHaveBeenCalledWith(
    `${endpoint}/close`,
    undefined,
    expect.anything()
  )
})
