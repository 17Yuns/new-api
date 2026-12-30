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
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import { SettingsPageProvider } from '../../components/settings-page-context'
import { RateLimitSection } from '../rate-limit-section'
import { RateLimitVisualEditor } from '../rate-limit-visual-editor'

const update = vi.hoisted(() => vi.fn())
vi.mock('../../hooks/use-update-option', () => ({
  useUpdateOption: () => ({ mutateAsync: update, isPending: false }),
}))

const defaults = {
  ModelRequestRateLimitEnabled: true,
  ModelRequestRateLimitDurationMinutes: 2,
  ModelRequestRateLimitCount: 0,
  ModelRequestRateLimitSuccessCount: 100,
  ModelRequestRateLimitGroup: '{"base":[30,12]}',
}

function LimitSettings() {
  const [actions, setActions] = useState<HTMLDivElement | null>(null)
  return (
    <SettingsPageProvider actionsContainer={actions}>
      <div ref={setActions} />
      <RateLimitSection defaultValues={defaults} />
    </SettingsPageProvider>
  )
}

afterEach(async () => {
  update.mockReset()
  await i18next.changeLanguage('en')
})

test('edits per-account pricing group limits without submitting the outer settings form', async () => {
  const user = userEvent.setup()
  render(<LimitSettings />)
  expect(
    screen.getByRole('switch', { name: 'Enable pricing group rate limits' })
  ).toBeChecked()
  const period = screen.getAllByRole('spinbutton')[0]
  fireEvent.change(period, { target: { value: '5' } })
  await user.click(screen.getByRole('button', { name: 'Add group' }))
  const dialog = within(screen.getByRole('dialog'))
  const group = dialog.getByRole('textbox', { name: 'Pricing group' })
  await user.type(group, 'base')
  await user.click(dialog.getByRole('button', { name: 'Add' }))
  expect(await dialog.findByText('Group name already exists')).toBeVisible()
  await user.clear(group)
  await user.type(group, 'premium')
  const [total, success] = dialog.getAllByRole('spinbutton')
  fireEvent.change(total, { target: { value: '60' } })
  fireEvent.change(success, { target: { value: '45' } })
  await user.click(dialog.getByRole('button', { name: 'Add' }))
  expect(await screen.findByRole('cell', { name: 'premium' })).toBeVisible()
  expect(update).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Save rate limits' }))
  await waitFor(() => expect(update).toHaveBeenCalledTimes(2))
  expect(update).toHaveBeenCalledWith({
    key: 'ModelRequestRateLimitDurationMinutes',
    value: 5,
  })
  const groups = update.mock.calls.find(
    ([v]) => v.key === 'ModelRequestRateLimitGroup'
  )
  expect(JSON.parse(groups?.[0].value)).toEqual({
    base: [30, 12],
    premium: [60, 45],
  })
})

test('rejects fractional limits and incomplete pricing group records before saving', async () => {
  const user = userEvent.setup()
  render(<LimitSettings />)
  const period = screen.getAllByRole('spinbutton')[0]
  const save = screen.getByRole('button', { name: 'Save rate limits' })
  fireEvent.change(period, { target: { value: '0' } })
  await user.click(save)
  expect(await screen.findByText('Enter a positive integer')).toBeVisible()
  fireEvent.change(period, { target: { value: '2' } })
  await user.click(screen.getByRole('button', { name: 'JSON Mode' }))
  const field = screen.getByRole('textbox', { name: 'Pricing group limits' })
  for (const value of [
    '{"standard":[4.5,2]}',
    '{"standard":[1]}',
    '{" ":[2,2]}',
  ]) {
    fireEvent.input(field, { target: { value } })
    await user.click(save)
    expect(
      await screen.findByText(
        'Invalid JSON format or values out of allowed range'
      )
    ).toBeVisible()
  }
  expect(update).not.toHaveBeenCalled()
})

test('formats request counts as the active language changes', async () => {
  render(
    <RateLimitVisualEditor value='{"basic":[12000,3500]}' onChange={vi.fn()} />
  )
  for (const language of [
    'zhCN',
    'zhTW',
    'en',
    'fr',
    'ru',
    'ja',
    'vi',
    'invalid_locale',
  ]) {
    await act(async () => {
      await i18next.changeLanguage(language)
    })
    const [total, success] = screen.getAllByRole('cell').slice(1, 3)
    let expected = ['12,000', '3,500']
    if (language === 'fr' || language === 'ru') {
      expected = ['12 000', '3 500']
    } else if (language === 'vi') {
      expected = ['12.000', '3.500']
    }
    expect(
      [total, success].map((c) => c.textContent?.replaceAll(/\s/g, ' '))
    ).toEqual(expected)
  }
})
