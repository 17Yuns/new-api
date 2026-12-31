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
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import { TraceFilters, TraceList } from '../trace-list'

it('restores every applied filter when returning from a trace and clears them on reset', async () => {
  const user = userEvent.setup()
  const search = {
    request_id: 'req-52',
    model: 'test-model',
    user_id: '11',
    channel_id: '23',
    status: 'failed' as const,
  }
  const onSearch = vi.fn()
  render(<TraceFilters search={search} onSearch={onSearch} />)
  expect(screen.getByLabelText('Request ID')).toHaveValue('req-52')
  expect(screen.getByLabelText('Model')).toHaveValue('test-model')
  expect(screen.getByLabelText('User ID')).toHaveValue('11')
  expect(screen.getByLabelText('Channel ID')).toHaveValue('23')
  expect(screen.getByLabelText('Status')).toHaveValue('failed')
  await user.click(screen.getByRole('button', { name: 'Reset' }))
  expect(screen.getByLabelText('Status')).toHaveValue('')
  expect(screen.getByLabelText('Model')).toHaveValue('')
  expect(onSearch).toHaveBeenCalledWith({})
})

it('marks invalid IDs and prevents submission until corrected', async () => {
  const user = userEvent.setup()
  const onSearch = vi.fn()
  render(<TraceFilters search={{}} onSearch={onSearch} />)
  const id = screen.getByLabelText('Channel ID')
  await user.type(id, '-1')
  await user.click(screen.getByRole('button', { name: 'Search' }))
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(id).toBeInvalid()
  expect(onSearch).not.toHaveBeenCalled()
  await user.clear(id)
  await user.type(id, '17')
  await user.keyboard('{Enter}')
  expect(onSearch).toHaveBeenCalledWith(
    expect.objectContaining({ channel_id: '17' }),
    expect.anything()
  )
})

it('shows the empty state without a selectable row when no traces match', () => {
  render(<TraceList rows={[]} onSelect={vi.fn()} />)
  expect(screen.getByText('No request traces found')).toBeVisible()
  expect(screen.queryByRole('row')).not.toBeInTheDocument()
})

it('lets mobile rows grow when a long retry path wraps and opens the correct request', async () => {
  const user = userEvent.setup()
  const onSelect = vi.fn()
  const first = {
    request_id: 'req-01',
    user_id: 7,
    token_id: 8,
    model: 'test',
    route: 'POST /v1/responses',
    started_ms: 1000,
    updated_ms: 1800,
    finished_ms: 1800,
    first_byte_ms: 320,
    http_status: 200,
    status: 'success' as const,
    stream: false,
    request_bytes: 38,
    response_bytes: 81,
    redacted: true,
    attempts: [
      {
        number: 1,
        channel_id: 2,
        channel_name: 'provider'.repeat(16),
        provider: 'OpenAI',
        started_ms: 1010,
        duration_ms: 789,
        status: 'success' as const,
      },
    ],
  }
  render(
    <TraceList
      rows={[first, { ...first, request_id: 'req-02' }]}
      onSelect={onSelect}
    />
  )
  const rows = screen.getAllByRole('row')
  expect(rows[1]).toHaveClass('max-md:h-auto!')
  expect(rows[2]).toHaveClass('max-md:h-auto!')
  await user.click(
    screen.getByRole('button', { name: 'View request trace req-02' })
  )
  expect(onSelect).toHaveBeenCalledWith('req-02')
})
