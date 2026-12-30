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
import { zodResolver } from '@hookform/resolvers/zod'
import {
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { toIntlLocale } from '@/i18n/languages'
import { formatGroupAccessRuleSummary } from '@/lib/group-access-rule'
import {
  DEFAULT_CURRENCY_CONFIG,
  useSystemConfigStore,
} from '@/stores/system-config-store'

import { SettingsPageProvider } from '../../components/settings-page-context'
import { positiveIntegerSchema } from '../../utils/numeric-field'
import { GroupRatioForm } from '../group-ratio-form'

const defaults = {
  UserGroups:
    '{"default":{"description":"Default tier","discount_ratio":1,"topup_ratio":1,"default_pricing_group":"default"},"vip":{"description":"VIP tier","discount_ratio":0.8,"topup_ratio":1.2,"default_pricing_group":"default"}}',
  GroupRatio: '{"default":1,"vip":0.8}',
  TopupGroupRatio: '{"vip":1.2}',
  UserUsableGroups: '{"default":"Standard access","vip":"Premium access"}',
  GroupIcons: '{}',
  GroupAccessRules: '{}',
  GroupGroupRatio: '{}',
  AutoGroups: '["default","vip"]',
  MaxTokenAutoGroups: 5,
  DefaultUseAutoGroup: false,
  GroupSpecialUsableGroup: '{}',
}

const schema = z.object({
  UserGroups: z.string().optional(),
  GroupRatio: z.string(),
  TopupGroupRatio: z.string(),
  UserUsableGroups: z.string(),
  GroupIcons: z.string().optional(),
  GroupAccessRules: z.string().optional(),
  GroupGroupRatio: z.string(),
  AutoGroups: z.string().refine((value) => {
    try {
      return Array.isArray(JSON.parse(value))
    } catch {
      return false
    }
  }, 'Expected a JSON array of group identifiers'),
  MaxTokenAutoGroups: positiveIntegerSchema('Enter a positive integer'),
  DefaultUseAutoGroup: z.boolean(),
  GroupSpecialUsableGroup: z.string(),
})

type FixtureValues = z.infer<typeof schema>

function Fixture(props: {
  onSave?: (values: FixtureValues) => Promise<void>
  initial?: Partial<typeof defaults>
  isSaving?: boolean
}) {
  const [actions, setActions] = useState<HTMLDivElement | null>(null)
  const form = useForm({
    defaultValues: { ...defaults, ...props.initial },
    resolver: zodResolver(schema),
  })
  return (
    <SettingsPageProvider actionsContainer={actions}>
      <div ref={setActions} />
      <GroupRatioForm
        form={form}
        onSave={props.onSave ?? (async () => {})}
        isSaving={props.isSaving ?? false}
      />
    </SettingsPageProvider>
  )
}

describe('group settings workspace', () => {
  afterEach(() => {
    useSystemConfigStore
      .getState()
      .setConfig({ currency: { ...DEFAULT_CURRENCY_CONFIG } })
  })

  it.each(['zhCN', 'zhTW', 'en', 'fr', 'ja', 'ru', 'vi', 'invalid_locale'])(
    'preserves single-unit precision for %s',
    (language) => {
      useSystemConfigStore.getState().setConfig({
        currency: { ...DEFAULT_CURRENCY_CONFIG, quotaDisplayType: 'USD' },
      })
      const summary = formatGroupAccessRuleSummary(
        { enabled: true, min_balance: 1.000002 },
        toIntlLocale(language),
        (key) => key
      )
      expect(summary).toMatch(/1[.,]000002/)
    }
  )

  it('opens the JSON editor when a hidden group setting prevents saving', async () => {
    const onSave = vi.fn(async (_values: FixtureValues) => {})
    render(<Fixture initial={{ AutoGroups: '{}' }} onSave={onSave} />)
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Save group settings' }))
    expect(
      await screen.findByText('Expected a JSON array of group identifiers')
    ).toBeVisible()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('requires an explicit zero to make a discount free', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(async (_values: FixtureValues) => {})
    render(<Fixture onSave={onSave} />)
    await user.click(screen.getByRole('tab', { name: 'User groups' }))
    const discount = screen.getAllByRole('spinbutton', {
      name: 'Discount ratio',
    })[1]
    const save = screen.getByRole('button', { name: 'Save group settings' })
    await user.clear(discount)
    expect(save).toBeDisabled()
    await user.type(discount, '0')
    await user.click(save)
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(
      JSON.parse(onSave.mock.calls[0][0].UserGroups ?? '{}').vip.discount_ratio
    ).toBe(0)
  })

  it('does not recreate removed pricing pools or assign a price to Auto when editing pricing', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(async (_values: FixtureValues) => {})
    render(
      <Fixture
        initial={{
          UserUsableGroups:
            '{"default":"Standard","auto":"Auto","removed":"Old"}',
        }}
        onSave={onSave}
      />
    )
    await user.click(screen.getByRole('button', { name: 'Add group' }))
    await user.click(
      screen.getByRole('button', { name: 'Save group settings' })
    )
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    const saved = onSave.mock.calls[0][0]
    expect(JSON.parse(saved.GroupRatio)).toEqual({
      group_1: 1,
      default: 1,
      vip: 0.8,
    })
    expect(JSON.parse(saved.UserUsableGroups)).toMatchObject({ auto: 'Auto' })
  })

  it('keeps pricing group duplicates editable and prevents overwriting the existing price', async () => {
    const user = userEvent.setup()
    render(<Fixture />)
    const name = screen.getAllByRole('textbox', { name: 'Group name' })[1]
    await user.clear(name)
    await user.type(name, 'default')
    expect(name).toHaveAttribute('aria-invalid', 'true')
    expect(
      screen.getByRole('button', { name: 'Save group settings' })
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Switch to JSON' })
    ).toBeDisabled()
    await user.type(name, '-2')
    expect(
      screen.getByRole('button', { name: 'Save group settings' })
    ).toBeEnabled()
  })

  it('allows correcting a duplicate default name and blocks saving duplicate memberships', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(async (_values: FixtureValues) => {})
    render(<Fixture onSave={onSave} />)
    await user.click(screen.getByRole('tab', { name: 'User groups' }))
    const [original, name] = screen.getAllByRole('textbox', {
      name: 'User group name',
    })
    expect(original).toBeDisabled()
    await user.clear(name)
    await user.type(name, 'default')
    expect(name).toBeEnabled()
    expect(name).toHaveAttribute('aria-invalid', 'true')
    const save = screen.getByRole('button', { name: 'Save group settings' })
    expect(save).toBeDisabled()
    await user.clear(name)
    await user.type(name, 'gold')
    await user.click(save)
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(
      JSON.parse(onSave.mock.calls[0][0].UserGroups ?? '{}')
    ).toMatchObject({
      default: { discount_ratio: 1 },
      gold: { discount_ratio: 0.8 },
    })
  })
  it('filters by description and clears search without discarding edits', async () => {
    const user = userEvent.setup()
    render(<Fixture />)
    const search = screen.getByRole('textbox', {
      name: 'Search groups by name or description',
    })
    await user.type(search, 'PREMIUM')
    expect(screen.getAllByRole('textbox', { name: 'Group name' })).toHaveLength(
      1
    )
    expect(screen.getByRole('textbox', { name: 'Group name' })).toHaveValue(
      'vip'
    )
    await user.clear(screen.getByRole('spinbutton', { name: 'Ratio' }))
    await user.type(screen.getByRole('spinbutton', { name: 'Ratio' }), '0.6')
    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(screen.getAllByRole('textbox', { name: 'Group name' })).toHaveLength(
      2
    )
    expect(screen.getAllByRole('spinbutton', { name: 'Ratio' })[1]).toHaveValue(
      0.6
    )
    await user.type(search, 'missing')
    expect(screen.getByText('No results found')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Add group' }))
    expect(search).toHaveValue('')
    expect(
      screen
        .getAllByRole<HTMLInputElement>('textbox', { name: 'Group name' })
        .map((input) => input.value)
    ).toEqual(['group_1', 'default', 'vip'])
    expect(screen.getAllByRole('spinbutton', { name: 'Ratio' })[2]).toHaveValue(
      0.6
    )
  })

  it('keeps the fractional part while editing a small base ratio', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(async (_values: FixtureValues) => {})
    render(<Fixture onSave={onSave} />)
    const ratio = screen.getAllByRole<HTMLInputElement>('spinbutton', {
      name: 'Ratio',
    })[1]
    await user.clear(ratio)
    await user.type(ratio, '0.05')
    expect(ratio).toHaveValue(0.05)

    await user.click(
      screen.getByRole('button', { name: 'Save group settings' })
    )
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce())
    expect(JSON.parse(onSave.mock.calls[0][0].GroupRatio)).toEqual({
      default: 1,
      vip: 0.05,
    })
  })

  it('prepends consecutive new groups and saves them without changing existing settings', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(async (_values: FixtureValues) => {})
    render(<Fixture onSave={onSave} />)

    await user.click(screen.getByRole('button', { name: 'Add group' }))
    await user.click(screen.getByRole('button', { name: 'Add group' }))
    expect(
      screen
        .getAllByRole<HTMLInputElement>('textbox', { name: 'Group name' })
        .map((input) => input.value)
    ).toEqual(['group_2', 'group_1', 'default', 'vip'])

    await user.click(
      screen.getByRole('button', { name: 'Save group settings' })
    )
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    const saved = onSave.mock.calls[0][0]
    expect(JSON.parse(saved.GroupRatio)).toEqual({
      group_2: 1,
      group_1: 1,
      default: 1,
      vip: 0.8,
    })
    expect(JSON.parse(saved.UserUsableGroups)).toEqual({
      group_2: '',
      group_1: '',
      default: 'Standard access',
      vip: 'Premium access',
    })
    expect(JSON.parse(saved.TopupGroupRatio)).toEqual({ vip: 1.2 })
    expect(saved.AutoGroups).toBe(defaults.AutoGroups)
  })

  it('keeps unfinished visibility rules while switching sections and supports keyboard tabs', async () => {
    const user = userEvent.setup()
    render(
      <Fixture
        initial={{
          GroupSpecialUsableGroup: '{"vip":{"+:default":"Standard"}}',
        }}
      />
    )
    const pricing = screen.getByRole('tab', { name: 'Pricing groups' })
    pricing.focus()
    await user.keyboard('{ArrowRight}{Enter}')
    expect(
      screen.getByRole('tab', { name: 'Special ratio rules' })
    ).toHaveAttribute('aria-selected', 'true')
    expect(
      screen.queryByRole('table', { name: 'Pricing groups' })
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Group visibility' }))
    await user.click(screen.getByRole('button', { name: 'Add rule' }))
    expect(
      screen.getAllByRole('combobox', { name: 'Group name' })
    ).toHaveLength(2)
    await user.click(pricing)
    await user.click(screen.getByRole('tab', { name: 'Group visibility' }))
    expect(
      screen.getAllByRole('combobox', { name: 'Group name' })
    ).toHaveLength(2)
    const toggle = screen.getByRole('button', { name: 'Rules for vip' })
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await user.click(screen.getByRole('button', { name: 'Add rule' }))
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
  })

  it('reorders and removes auto groups with named controls and saves across sections', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(async (_values: FixtureValues) => {})
    render(<Fixture onSave={onSave} />)
    await user.click(screen.getByRole('tab', { name: 'Auto group order' }))
    const list = screen.getByRole('list', { name: 'Auto group order' })
    expect(
      screen.getByRole('button', { name: 'Move default up' })
    ).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move vip down' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Move vip up' }))
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('vip')
    await user.click(
      screen.getByRole('switch', { name: 'Default to auto groups' })
    )
    await user.click(screen.getByRole('button', { name: 'Remove default' }))
    expect(screen.getByRole('button', { name: 'Move vip up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move vip down' })).toBeDisabled()
    await user.click(screen.getByRole('tab', { name: 'Pricing groups' }))
    await user.click(
      screen.getByRole('button', { name: 'Save group settings' })
    )
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        AutoGroups: '[\n  "vip"\n]',
        DefaultUseAutoGroup: true,
      })
    )
  })

  it('reorders from the drag handle with arrow keys, preserves unknown groups and saves the new order', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(async (_values: FixtureValues) => {})
    render(
      <Fixture
        onSave={onSave}
        initial={{
          AutoGroups: '["default","vip","retired"]',
          MaxTokenAutoGroups: 1,
        }}
      />
    )
    await user.click(screen.getByRole('tab', { name: 'Auto group order' }))
    const list = screen.getByRole('list', { name: 'Auto group order' })
    const handle = screen.getByRole('button', {
      name: 'Drag default to reorder',
    })
    handle.focus()
    await user.keyboard('{ArrowUp}')
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent(
      'default'
    )
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}')
    expect(within(list).getAllByRole('listitem')[2]).toHaveTextContent(
      'default'
    )
    expect(handle).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(within(list).getAllByRole('listitem')[1]).toHaveTextContent(
      'default'
    )
    expect(screen.getByText('Not in pricing table')).toBeVisible()
    await user.click(screen.getByRole('tab', { name: 'Pricing groups' }))
    await user.click(
      screen.getByRole('button', { name: 'Save group settings' })
    )
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(JSON.parse(onSave.mock.calls[0][0].AutoGroups)).toEqual([
      'vip',
      'default',
      'retired',
    ])
  })

  it('keeps a single auto group unchanged when using its drag handle keyboard controls', async () => {
    const user = userEvent.setup()
    render(<Fixture initial={{ AutoGroups: '["default"]' }} />)
    await user.click(screen.getByRole('tab', { name: 'Auto group order' }))
    const handle = screen.getByRole('button', {
      name: 'Drag default to reorder',
    })
    handle.focus()
    await user.keyboard('{ArrowUp}{ArrowDown}')
    const list = screen.getByRole('list', { name: 'Auto group order' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(1)
    expect(within(list).getByRole('listitem')).toHaveTextContent('default')
    expect(handle).toHaveFocus()
    expect(
      screen.getByRole('button', { name: 'Move default up' })
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Move default down' })
    ).toBeDisabled()
  })

  it('opens the auto section and focuses its invalid limit when saving from another section', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(async (_values: FixtureValues) => {})
    render(<Fixture onSave={onSave} />)
    await user.click(screen.getByRole('tab', { name: 'Auto group order' }))
    fireEvent.change(
      screen.getByRole('spinbutton', {
        name: 'Maximum custom groups per token',
      }),
      { target: { value: '0' } }
    )
    await user.click(screen.getByRole('tab', { name: 'Pricing groups' }))
    await user.click(
      screen.getByRole('button', { name: 'Save group settings' })
    )
    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: 'Auto group order' })
      ).toHaveAttribute('aria-selected', 'true')
    )
    const input = screen.getByRole('spinbutton', {
      name: 'Maximum custom groups per token',
    })
    expect(input).toHaveAttribute('aria-invalid', 'true')
    await waitFor(() => expect(input).toHaveFocus())
    expect(screen.getByText('Enter a positive integer')).toBeVisible()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('shows empty state guidance and disables save during a pending request', async () => {
    const user = userEvent.setup()
    render(
      <Fixture
        isSaving
        initial={{
          GroupRatio: '{}',
          TopupGroupRatio: '{}',
          UserUsableGroups: '{}',
          AutoGroups: '[]',
        }}
      />
    )
    expect(
      screen.getByText('No groups yet. Add a group to get started.')
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled()
    await user.click(screen.getByRole('tab', { name: 'Special ratio rules' }))
    expect(
      screen.getByText('Base group ratios apply until you add an override.')
    ).toBeVisible()
    await user.click(screen.getByRole('tab', { name: 'Auto group order' }))
    expect(screen.getByText('No auto groups configured')).toBeVisible()
  })

  it('preserves pricing edits when switching between visual and JSON editors', async () => {
    const user = userEvent.setup()
    render(<Fixture />)
    await user.clear(
      screen.getAllByRole('textbox', { name: 'Group description' })[1]
    )
    await user.type(
      screen.getAllByRole('textbox', { name: 'Group description' })[1],
      'Updated description'
    )
    await user.click(screen.getByRole('button', { name: 'Switch to JSON' }))
    await user.click(screen.getByRole('button', { name: 'Switch to Visual' }))
    expect(
      screen.getAllByRole('textbox', { name: 'Group description' })[1]
    ).toHaveValue('Updated description')
  })

  it('selects and saves a model logo for a pricing group', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(async (_values: FixtureValues) => {})
    render(<Fixture onSave={onSave} />)

    await user.click(screen.getByRole('button', { name: 'Model logo: vip' }))
    await user.click(await screen.findByRole('button', { name: 'Claude' }))

    await user.click(
      screen.getByRole('button', { name: 'Save group settings' })
    )
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    const saved = onSave.mock.calls[0][0]
    expect(JSON.parse(saved.GroupIcons ?? '{}')).toEqual({
      vip: 'Claude.Color',
    })
  })

  it('edits user groups independently and shows multiplied default in override rules', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(async (_values: FixtureValues) => {})
    render(
      <Fixture
        onSave={onSave}
        initial={{
          GroupRatio: '{"default":1,"claude":1.3}',
          UserUsableGroups: '{"default":"Default","claude":"Claude"}',
          GroupGroupRatio: '{"vip":{"claude":0.9}}',
        }}
      />
    )

    await user.click(screen.getByRole('tab', { name: 'User groups' }))
    const userGroupsTable = screen.getByRole('table', { name: 'User groups' })
    const vipRow = within(userGroupsTable)
      .getByDisplayValue('vip')
      .closest('tr')
    if (!vipRow) throw new Error('Expected vip user group row')
    const [discountInput] = within(vipRow).getAllByRole('spinbutton')
    expect(discountInput).toHaveValue(0.8)

    await user.click(screen.getByRole('tab', { name: 'Special ratio rules' }))
    await user.click(screen.getByRole('button', { name: 'Rules for vip' }))
    expect(
      screen.getByText('(instead of 1.04 = 0.8 × 1.3)')
    ).toBeInTheDocument()
  })

  it('configures user group badge style and auto-promotion rules and serializes them on save', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(async (_values: FixtureValues) => {})
    render(<Fixture onSave={onSave} />)

    await user.click(screen.getByRole('tab', { name: 'User groups' }))

    // Default group cannot open auto-promotion config
    expect(
      screen.getByRole('button', { name: 'Configure auto-promotion: default' })
    ).toBeDisabled()

    // Open badge customizer for vip
    await user.click(
      screen.getByRole('button', { name: 'Configure badge: vip' })
    )
    await user.click(
      await screen.findByRole('button', { name: /Imperial Gold/i })
    )
    const labelInput = screen.getByRole('textbox', { name: 'Display label' })
    await user.type(labelInput, 'VIP Gold')

    // Switch to Auto-promotion tab and configure thresholds
    await user.click(screen.getByRole('tab', { name: 'Auto-promotion' }))
    await user.click(
      screen.getByRole('switch', { name: 'Enable auto-promotion' })
    )
    expect(
      screen.getByText(
        'Set at least one threshold greater than 0 before saving when auto-promotion is enabled.'
      )
    ).toBeVisible()

    const spendInput = screen.getByRole('spinbutton', {
      name: 'Minimum cumulative spend (USD)',
    })
    await user.clear(spendInput)
    await user.type(spendInput, '100')

    await user.click(screen.getByRole('button', { name: 'Any (OR)' }))

    // Close sheet and save
    await user.keyboard('{Escape}')
    await user.click(
      screen.getByRole('button', { name: 'Save group settings' })
    )
    await waitFor(() => expect(onSave).toHaveBeenCalled())

    const savedGroups = JSON.parse(onSave.mock.calls[0][0].UserGroups ?? '{}')
    expect(savedGroups.vip.badge).toEqual({
      label: 'VIP Gold',
      icon: 'crown',
      style: 'shimmer',
      gradient_from: '#92400e',
      gradient_via: '#d97706',
      gradient_to: '#b45309',
      gradient_angle: 120,
      text_color: '#fffbeb',
      avatar_mode: 'ring',
    })
    expect(savedGroups.vip.auto_promote).toEqual({
      enabled: true,
      priority: 10,
      match_mode: 'any',
      min_used_quota: 100,
    })
    expect(savedGroups.default.badge).toBeUndefined()
    expect(savedGroups.default.auto_promote).toBeUndefined()
  })

  it('uses configured CNY display currency for auto-promotion thresholds and converts to system USD on save', async () => {
    useSystemConfigStore.getState().setConfig({
      currency: {
        ...DEFAULT_CURRENCY_CONFIG,
        quotaDisplayType: 'CNY',
        usdExchangeRate: 7,
      },
    })

    const user = userEvent.setup()
    const onSave = vi.fn(async (_values: FixtureValues) => {})
    render(<Fixture onSave={onSave} />)

    await user.click(screen.getByRole('tab', { name: 'User groups' }))
    await user.click(
      screen.getByRole('button', { name: 'Configure auto-promotion: vip' })
    )
    await user.click(
      screen.getByRole('switch', { name: 'Enable auto-promotion' })
    )

    const spendInput = screen.getByRole('spinbutton', {
      name: 'Minimum cumulative spend (CNY)',
    })
    await user.clear(spendInput)
    await user.type(spendInput, '700')

    await user.keyboard('{Escape}')
    expect(screen.getByText(/Spend ≥ ¥700/)).toBeInTheDocument()

    await user.click(
      screen.getByRole('button', { name: 'Save group settings' })
    )
    await waitFor(() => expect(onSave).toHaveBeenCalled())

    const savedGroups = JSON.parse(onSave.mock.calls[0][0].UserGroups ?? '{}')
    expect(savedGroups.vip.auto_promote.min_used_quota).toBe(100)
  })

  it('blocks invalid rule JSON before changing modes or saving', () => {
    render(
      <Fixture initial={{ GroupAccessRules: '{"vip":{"enabled":true}}' }} />
    )
    expect(
      screen.getByRole('button', { name: 'Save group settings' })
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Switch to Visual' })
    ).toBeDisabled()
  })

  it('keeps a large token threshold attached to a renamed pricing group', async () => {
    useSystemConfigStore.getState().setConfig({
      currency: { ...DEFAULT_CURRENCY_CONFIG, quotaDisplayType: 'TOKENS' },
    })
    const user = userEvent.setup()
    const onSave = vi.fn(async (_values: FixtureValues) => {})
    render(<Fixture onSave={onSave} />)
    await user.click(
      screen.getByRole('button', { name: 'Configure access rule: vip' })
    )
    await user.click(screen.getByRole('switch', { name: 'Enable access rule' }))
    fireEvent.change(
      screen.getByRole('spinbutton', { name: /Minimum balance/ }),
      {
        target: { value: '1500000000' },
      }
    )
    await user.keyboard('{Escape}')
    fireEvent.change(
      screen.getAllByRole('textbox', { name: 'Group name' })[1],
      {
        target: { value: 'plus' },
      }
    )
    await user.click(
      screen.getByRole('button', { name: 'Save group settings' })
    )
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(
      JSON.parse(onSave.mock.calls[0][0].GroupAccessRules ?? '{}')
    ).toEqual({
      plus: expect.objectContaining({ min_balance: 3000 }),
    })
  })

  it('configures a pricing group balance access rule with currency conversion and blocks saving without thresholds', async () => {
    useSystemConfigStore.getState().setConfig({
      currency: {
        ...DEFAULT_CURRENCY_CONFIG,
        quotaDisplayType: 'CNY',
        usdExchangeRate: 7,
      },
    })

    const user = userEvent.setup()
    const onSave = vi.fn(async (_values: FixtureValues) => {})
    render(
      <Fixture
        onSave={onSave}
        initial={{
          GroupRatio: '{"default":1,"claude":1.2}',
          UserUsableGroups: '{"default":"Standard","claude":"Claude"}',
        }}
      />
    )

    await user.click(
      screen.getByRole('button', { name: 'Configure access rule: claude' })
    )
    await user.click(screen.getByRole('switch', { name: 'Enable access rule' }))
    expect(
      screen.getByText(
        'Set at least one threshold greater than 0 before saving when the access rule is enabled.'
      )
    ).toBeVisible()
    await user.keyboard('{Escape}')
    expect(
      screen.getByRole('button', { name: 'Save group settings' })
    ).toBeDisabled()

    await user.click(
      screen.getByRole('button', { name: 'Configure access rule: claude' })
    )
    const balanceInput = screen.getByRole('spinbutton', {
      name: 'Minimum balance (CNY)',
    })
    await user.clear(balanceInput)
    await user.type(balanceInput, '70')
    await user.click(screen.getByRole('button', { name: 'Greater than (>)' }))
    await user.click(
      screen.getByRole('switch', { name: 'Exempt administrators' })
    )

    await user.keyboard('{Escape}')
    expect(screen.getByText(/Balance > ¥70/)).toBeInTheDocument()

    const save = screen.getByRole('button', { name: 'Save group settings' })
    expect(save).toBeEnabled()
    await user.click(save)
    await waitFor(() => expect(onSave).toHaveBeenCalled())

    const savedRules = JSON.parse(
      onSave.mock.calls[0][0].GroupAccessRules ?? '{}'
    )
    expect(savedRules.claude).toEqual({
      enabled: true,
      match_mode: 'all',
      min_balance: 10,
      balance_operator: 'gt',
      exempt_admin: false,
    })
  })
})
