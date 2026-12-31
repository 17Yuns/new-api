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
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { TraceSettings } from '../trace-settings'

const policy = {
  enabled: true,
  capture: true,
  redact: true,
  retention_hours: 24,
  body_kib: 64,
  revision: 3,
}
const scope = 'channel.trace.configure'

afterEach(() => {
  vi.restoreAllMocks()
})

it('disables dependent switches and prevents saving an invalid body limit', async () => {
  const user = userEvent.setup()
  const client = new QueryClient()
  const get = vi.spyOn(api, 'get')
  const view = render(
    <QueryClientProvider client={client}>
      <TraceSettings
        policy={policy}
        access='read-grant'
        onClose={vi.fn()}
        onExpired={vi.fn()}
      />
    </QueryClientProvider>
  )
  const save = screen.getByRole('button', { name: 'Save changes' })
  expect(save).toBeDisabled()
  await user.click(
    screen.getByRole('switch', { name: 'Record request traces' })
  )
  expect(
    screen.getByRole('switch', { name: 'Redact content' })
  ).toHaveAttribute('aria-disabled', 'true')
  expect(
    screen.getByRole('switch', { name: /Capture request/ })
  ).toHaveAttribute('aria-disabled', 'true')
  const limit = screen.getByRole('spinbutton', { name: /Limit per body/ })
  await user.clear(limit)
  await user.type(limit, '257')
  expect(limit).toBeInvalid()
  await user.click(save)
  expect(get).not.toHaveBeenCalled()
  view.unmount()
  client.clear()
})

it('asks for explicit confirmation and verifies the exact revision and values before enabling original content', async () => {
  const user = userEvent.setup()
  const client = new QueryClient()
  const close = vi.fn()
  const next = { ...policy, redact: false }
  const get = vi.spyOn(api, 'get').mockResolvedValue({
    data: {
      success: true,
      data: {
        scope,
        methods: [{ method: '2fa', available: true }],
        oauth_providers: [],
        password_encryption_enabled: false,
      },
    },
  })
  const post = vi.spyOn(api, 'post').mockImplementation(async (url) => {
    if (url === '/api/verify') {
      return {
        data: {
          success: true,
          data: {
            scope,
            method: '2fa',
            proof_token: 'configure-once',
            expires_at: Math.floor(Date.now() / 1000) + 60,
          },
        },
      }
    }
    if (url === '/api/channel/traces/settings') {
      return { data: { success: true, data: { ...next, revision: 4 } } }
    }
    throw new Error('Unexpected request')
  })
  const view = render(
    <QueryClientProvider client={client}>
      <TraceSettings
        policy={policy}
        access='read-grant'
        onClose={close}
        onExpired={vi.fn()}
      />
    </QueryClientProvider>
  )
  await user.click(screen.getByRole('switch', { name: 'Redact content' }))
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(await screen.findByRole('alertdialog')).toBeVisible()
  expect(get).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Continue' }))
  await user.type(
    await screen.findByLabelText('Authenticator code or backup code'),
    '123456'
  )
  expect(post).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Verify' }))
  await waitFor(() => expect(close).toHaveBeenCalled())
  expect(post).toHaveBeenCalledWith(
    '/api/verify',
    expect.objectContaining({ scope, context: next }),
    expect.anything()
  )
  expect(post).toHaveBeenCalledWith(
    '/api/channel/traces/settings',
    next,
    expect.objectContaining({
      headers: {
        'X-Trace-Access': 'read-grant',
        'X-Security-Proof': 'configure-once',
      },
    })
  )
  view.unmount()
  client.clear()
})
