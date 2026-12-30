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
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { assert, expect, test } from 'vitest'

import { GroupRatioVisualEditor } from '../group-ratio-visual-editor'

function PricingFixture() {
  const [settings, setSettings] = useState<Record<string, string>>({
    UserGroups:
      '{"default":{"description":"Default","discount_ratio":1,"topup_ratio":1,"default_pricing_group":"default"}}',
    GroupRatio: '{"default":1}',
    TopupGroupRatio: '{}',
    UserUsableGroups: '{}',
  })
  const [section, setSection] = useState<
    'user-groups' | 'pricing' | 'overrides' | 'visibility' | 'auto'
  >('pricing')
  return (
    <>
      <GroupRatioVisualEditor
        section={section}
        onSectionChange={setSection}
        defaultUseAutoGroupField={null}
        userGroups={settings.UserGroups}
        groupRatio={settings.GroupRatio}
        topupGroupRatio={settings.TopupGroupRatio}
        userUsableGroups={settings.UserUsableGroups}
        groupGroupRatio='{}'
        autoGroups='[]'
        maxTokenAutoGroupsField={null}
        groupSpecialUsableGroup='{}'
        onChange={(field, value) =>
          setSettings((current) => ({ ...current, [field]: value }))
        }
      />
      <output aria-label='Saved ratios'>{JSON.stringify(settings)}</output>
    </>
  )
}

test('GroupRatio preserves typed decimals and accepts them as valid numeric ratios', async () => {
  const user = userEvent.setup()
  render(<PricingFixture />)
  const table = screen.getByRole('table', { name: 'Pricing groups' })
  const row = within(table)
    .getByRole('textbox', { name: 'Group name' })
    .closest('tr')
  assert(row)
  const input = within(row).getAllByRole('spinbutton')[0] as HTMLInputElement
  fireEvent.change(input, { target: { value: '0.0' } })
  expect(input.value).toBe('0.0')
  await user.clear(input)
  await user.type(input, '0.04')
  expect(input).toHaveValue(0.04)
  await user.tab()
  expect(input.checkValidity()).toBe(true)
  const saved = JSON.parse(
    screen.getByRole('status', { name: 'Saved ratios' }).textContent ?? '{}'
  )
  expect(JSON.parse(saved.GroupRatio)).toEqual({ default: 0.04 })
  await user.clear(input)
  await user.type(input, '0.0001')
  expect(input).toHaveValue(0.0001)
  expect(input.checkValidity()).toBe(true)
  await user.clear(input)
  await user.type(input, '0.00001')
  expect(input.validity.stepMismatch).toBe(true)
  await user.clear(input)
  await user.type(input, '-0.04')
  expect(input.validity.rangeUnderflow).toBe(true)
})

test('User groups tab preserves typed decimals for discount_ratio and syncs TopupGroupRatio', async () => {
  const user = userEvent.setup()
  render(<PricingFixture />)
  await user.click(screen.getByRole('tab', { name: 'User groups' }))
  const table = screen.getByRole('table', { name: 'User groups' })
  const row = within(table)
    .getByRole('textbox', { name: 'User group name' })
    .closest('tr')
  assert(row)
  const [discountInput, topupInput] = within(row).getAllByRole(
    'spinbutton'
  ) as HTMLInputElement[]
  await user.clear(discountInput)
  await user.type(discountInput, '0.8')
  expect(discountInput).toHaveValue(0.8)
  await user.clear(topupInput)
  await user.type(topupInput, '0.95')
  expect(topupInput).toHaveValue(0.95)
  const saved = JSON.parse(
    screen.getByRole('status', { name: 'Saved ratios' }).textContent ?? '{}'
  )
  expect(JSON.parse(saved.UserGroups).default.discount_ratio).toBe(0.8)
  expect(JSON.parse(saved.TopupGroupRatio)).toEqual({ default: 0.95 })
})

test('account limits are independent of the pricing group and survive a discount edit', async () => {
  const user = userEvent.setup()
  render(<PricingFixture />)
  await user.click(screen.getByRole('tab', { name: 'User groups' }))
  for (const [name, value] of [
    ['Wallet concurrency', '5'],
    ['Requests per account', '37'],
    ['Window in minutes', '4'],
    ['Discount ratio', '0.7'],
  ]) {
    fireEvent.change(screen.getByRole('spinbutton', { name }), {
      target: { value },
    })
  }
  const saved = JSON.parse(
    screen.getByRole('status', { name: 'Saved ratios' }).textContent ?? '{}'
  )
  expect(JSON.parse(saved.UserGroups).default).toMatchObject({
    wallet_concurrency: 5,
    request_limit: 37,
    request_window_minutes: 4,
    discount_ratio: 0.7,
  })
})
