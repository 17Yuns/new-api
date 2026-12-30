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
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { ApiKey } from '../../types'

const { createInstance } = await import('i18next')
const { I18nextProvider, initReactI18next } = await import('react-i18next')
const { QueryClient, QueryClientProvider } =
  await import('@tanstack/react-query')
const { api } = await import('@/lib/api')
const { createAppQueryClient } = await import('@/lib/query-client')
const { ApiKeysProvider } = await import('../api-keys-provider')
const { ApiKeysMutateDrawer } = await import('../api-keys-mutate-drawer')

const i18n = createInstance()
await i18n.use(initReactI18next).init({
  lng: 'en',
  resources: { en: { translation: {} } },
})

type ApiMethod = (url: string, data?: unknown) => Promise<{ data: unknown }>
type MockableApi = {
  get: ApiMethod
  post: ApiMethod
}
type RenderedDrawer = {
  queryClient: InstanceType<typeof QueryClient>
}

const apiClient = api as unknown as MockableApi
const originalGet = apiClient.get
const originalPost = apiClient.post
let renderedDrawer: RenderedDrawer | null = null

function installApiFixtures(createdPayloads: Array<Record<string, unknown>>) {
  apiClient.get = async (url) => {
    switch (url) {
      case '/api/status':
        return { data: { data: { default_use_auto_group: true } } }
      case '/api/user/models':
        return { data: { success: true, data: [] } }
      case '/api/user/self/groups':
        return {
          data: {
            success: true,
            data: {
              auto: { desc: 'Automatic routing', ratio: 'auto' },
              default: { desc: 'Standard access', ratio: 1 },
              vip: { desc: 'Priority access', ratio: 2 },
            },
          },
        }
      case '/api/token/auto-groups':
        return {
          data: {
            success: true,
            data: {
              groups: ['vip', 'default'],
              max_count: 3,
              remaining_tokens: 2,
            },
          },
        }
      default:
        throw new Error(`Unexpected GET ${url}`)
    }
  }
  apiClient.post = async (url, data) => {
    expect(url).toBe('/api/token/')
    expect(data && typeof data === 'object').toBeTruthy()
    createdPayloads.push(data as Record<string, unknown>)
    return { data: { success: true, data: {} } }
  }
}

async function renderCreateDrawer(
  models: string[] = [],
  locked = false
): Promise<void> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const freshAt = Date.now() + 60_000
  queryClient.setQueryData(
    ['status'],
    { default_use_auto_group: !locked },
    { updatedAt: freshAt }
  )
  queryClient.setQueryData(
    ['user-models'],
    { success: true, data: models },
    { updatedAt: freshAt }
  )
  queryClient.setQueryData(
    ['user-groups'],
    {
      success: true,
      data: {
        auto: { desc: 'Automatic routing', ratio: 'auto' },
        default: { desc: 'Standard access', ratio: 1, locked },
        vip: { desc: 'Priority access', ratio: 2 },
      },
    },
    { updatedAt: freshAt }
  )
  queryClient.setQueryData(
    ['token-auto-groups'],
    {
      success: true,
      data: { groups: ['vip', 'default'], max_count: 3, remaining_tokens: 2 },
    },
    { updatedAt: freshAt }
  )
  renderedDrawer = { queryClient }

  render(
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        <ApiKeysProvider>
          <ApiKeysMutateDrawer open onOpenChange={() => undefined} />
        </ApiKeysProvider>
      </I18nextProvider>
    </QueryClientProvider>
  )
  await waitFor(
    () => {
      const saveButton = findButton('Save changes', false)
      expect(saveButton).toBeEnabled()
    },
    { timeout: 1500 }
  )
}

function findButton(text: string, required: true): HTMLButtonElement
function findButton(text: string, required: false): HTMLButtonElement | null
function findButton(text: string, required = true): HTMLButtonElement | null {
  const button = screen
    .queryAllByRole<HTMLButtonElement>('button')
    .find((candidate) => candidate.textContent?.includes(text))
  if (required && !button) {
    throw new Error(`Expected button containing "${text}"`)
  }
  return button ?? null
}

function getControlByLabel(labelText: 'Name' | 'Quantity'): HTMLInputElement
function getControlByLabel(labelText: 'Group'): HTMLButtonElement
function getControlByLabel(labelText: 'Auto group order'): HTMLElement
function getControlByLabel(labelText: string): HTMLElement {
  const label = [...document.querySelectorAll<HTMLLabelElement>('label')].find(
    (candidate) => candidate.textContent?.trim() === labelText
  )
  if (!label) {
    throw new Error(`Expected label "${labelText}"`)
  }

  const control =
    label.control ??
    label
      .closest('[data-slot="form-item"]')
      ?.querySelector<HTMLElement>(
        '[data-slot="form-control"], input, textarea, button[role="combobox"], [role="group"]'
      )
  if (!control) {
    throw new Error(`Expected control for label "${labelText}"`)
  }
  return control
}

function changeInput(input: HTMLInputElement, value: string): void {
  fireEvent.input(input, { target: { value } })
}

function selectComboboxOption(
  trigger: HTMLButtonElement,
  optionDescription: string
): void {
  fireEvent.click(trigger)
  const option = [
    ...document.querySelectorAll<HTMLElement>('[data-slot="command-item"]'),
  ].find((candidate) => candidate.textContent?.includes(optionDescription))
  if (!option) {
    throw new Error(`Expected option containing "${optionDescription}"`)
  }
  fireEvent.click(option)
}

afterEach(() => {
  apiClient.get = originalGet
  apiClient.post = originalPost
  localStorage.clear()
  if (renderedDrawer) {
    renderedDrawer.queryClient.clear()
    renderedDrawer = null
  }
})

describe('API keys mutate drawer Auto group integration', () => {
  test('skips a locked default on create and stops when all groups lock', async () => {
    installApiFixtures([])
    await renderCreateDrawer([], true)
    expect(getControlByLabel('Group')).toHaveTextContent('vip')
    renderedDrawer?.queryClient.setQueryData(['user-groups'], {
      success: true,
      data: { vip: { ratio: 2, locked: true } },
    })
    await waitFor(() => expect(findButton('Save changes', true)).toBeDisabled())
  })

  test.each(['/api/user/self/groups', '/api/token/auto-groups'])(
    'blocks stale group settings until %s recovers',
    async (path) => {
      installApiFixtures([])
      await renderCreateDrawer()
      changeInput(getControlByLabel('Name'), 'pending-key')
      const get = apiClient.get
      let unavailable = true
      apiClient.get = async (url) => {
        if (url === path && unavailable) {
          return { data: { success: false } }
        }
        return get(url)
      }
      const queryKey = path.endsWith('/auto-groups')
        ? ['token-auto-groups']
        : ['user-groups']
      await act(async () => {
        await renderedDrawer?.queryClient.invalidateQueries({ queryKey })
      })
      const retry = await screen.findByRole('button', { name: 'Retry' })
      expect(findButton('Save changes', true)).toBeDisabled()
      unavailable = false
      fireEvent.click(retry)
      await waitFor(() =>
        expect(findButton('Save changes', true)).toBeEnabled()
      )
      expect(getControlByLabel('Name')).toHaveValue('pending-key')
    }
  )

  test('keeps form values and never submits on model-list retry', async () => {
    const created: Array<Record<string, unknown>> = []
    installApiFixtures(created)
    const get = apiClient.get
    let unavailable = true
    apiClient.get = async (url) => {
      if (url === '/api/user/models' && unavailable) {
        return { data: { success: false } }
      }
      return get(url)
    }
    await renderCreateDrawer()
    changeInput(getControlByLabel('Name'), 'pending-key')
    fireEvent.click(findButton('Advanced Settings', true))
    const retry = await screen.findByRole('button', { name: 'Retry' })
    unavailable = false
    fireEvent.click(retry)
    expect(
      await screen.findByPlaceholderText('Select models (empty for allow all)')
    ).toBeVisible()
    expect(getControlByLabel('Name')).toHaveValue('pending-key')
    expect(created).toHaveLength(0)
  })

  test('rejects invalid batch quantities before creating any key', async () => {
    const created: Array<Record<string, unknown>> = []
    installApiFixtures(created)
    await renderCreateDrawer()
    changeInput(getControlByLabel('Name'), 'batch')
    const quantity = getControlByLabel('Quantity')
    for (const value of ['0', '1.5', '3', '99999999999999999999999', '']) {
      changeInput(quantity, value)
      const form = quantity.closest('form')
      if (!form) throw new Error('Expected the key creation form')
      fireEvent.submit(form)
      await waitFor(() =>
        expect(quantity).toHaveAttribute('aria-invalid', 'true')
      )
      expect(created).toHaveLength(0)
    }
  })

  test('inherits the root Auto order and sends an empty override for every batch-created key', async () => {
    const createdPayloads: Array<Record<string, unknown>> = []
    installApiFixtures(createdPayloads)
    await renderCreateDrawer()

    const groupTrigger = getControlByLabel('Group')
    expect(groupTrigger.textContent?.includes('auto')).toBe(true)
    expect(
      document.body.textContent?.includes(
        'Using the complete global Auto order (2 groups)'
      )
    ).toBe(true)
    expect(
      [
        ...document.querySelectorAll('[data-slot="global-auto-order-name"]'),
      ].map((item) => item.textContent)
    ).toEqual(['vip', 'default'])
    expect(findButton('Restore global Auto', true).disabled).toBe(true)

    changeInput(getControlByLabel('Name'), 'batch')
    changeInput(getControlByLabel('Quantity'), '2')
    fireEvent.click(findButton('Save changes', true))
    await waitFor(() => expect(createdPayloads).toHaveLength(2))

    expect(createdPayloads.length).toBe(2)
    expect(createdPayloads[0]?.name).toBe('batch')
    for (const payload of createdPayloads) {
      expect(payload.group).toBe('auto')
      expect(payload.auto_groups).toEqual([])
      expect(payload.cross_group_retry).toBe(true)
    }
  })

  test('preserves an unsaved custom order and mode after Auto to ordinary to Auto changes', async () => {
    const createdPayloads: Array<Record<string, unknown>> = []
    installApiFixtures(createdPayloads)
    await renderCreateDrawer()

    const autoOrderControl = getControlByLabel('Auto group order')
    const addGroupTrigger = autoOrderControl.querySelector<HTMLButtonElement>(
      'button[role="combobox"]'
    )
    if (!addGroupTrigger) {
      throw new Error('Expected Auto group order combobox')
    }
    selectComboboxOption(addGroupTrigger, 'Priority access')

    expect(
      document.querySelector('button[aria-label="Remove vip"]')
    ).toBeTruthy()
    expect(document.body.textContent?.includes('1 / 3 groups selected')).toBe(
      true
    )
    expect(findButton('Restore global Auto', true).disabled).toBe(false)

    const groupTrigger = getControlByLabel('Group')
    selectComboboxOption(groupTrigger, 'Standard access')
    expect(document.querySelector('button[aria-label="Remove vip"]')).toBe(null)
    selectComboboxOption(groupTrigger, 'Automatic routing')

    expect(
      document.querySelector('button[aria-label="Remove vip"]')
    ).toBeTruthy()
    expect(document.body.textContent?.includes('1 / 3 groups selected')).toBe(
      true
    )
    expect(findButton('Restore global Auto', true).disabled).toBe(false)

    changeInput(getControlByLabel('Name'), 'custom')
    fireEvent.click(findButton('Save changes', true))
    await waitFor(() => expect(createdPayloads).toHaveLength(1))
    expect(createdPayloads[0]?.auto_groups).toEqual(['vip'])
  })
})

describe('API key expiry across editing sessions', () => {
  test('blocks saving after a detail error and requires a deliberate replacement for an invalid expiry', async () => {
    installApiFixtures([])
    const detail = {
      id: 7,
      name: 'legacy',
      key: '',
      group: 'default',
      auto_groups: [],
      status: 1,
      remain_quota: 0,
      used_quota: 0,
      unlimited_quota: true,
      created_time: 1,
      accessed_time: 0,
      expired_time: 9_000_000_000_000,
      cross_group_retry: false,
      model_limits_enabled: false,
      model_limits: '',
      allow_ips: '',
      allow_user_quota_query: false,
    }
    const get = apiClient.get
    let unavailable = true
    apiClient.get = async (url) => {
      if (url !== '/api/token/7') return get(url)
      if (unavailable) {
        throw Object.assign(new Error('Failed request'), {
          response: { status: 500 },
        })
      }
      return { data: { success: true, data: detail } }
    }
    const put = vi
      .spyOn(api, 'put')
      .mockResolvedValue({ data: { success: true } })
    const redirect = vi.fn()
    const queryClient = createAppQueryClient(redirect)
    queryClient.setDefaultOptions({ queries: { retry: false } })
    queryClient.setQueryData(['status'], {})
    renderedDrawer = { queryClient }
    render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={i18n}>
          <ApiKeysProvider>
            <ApiKeysMutateDrawer
              open
              currentRow={detail}
              onOpenChange={vi.fn()}
            />
          </ApiKeysProvider>
        </I18nextProvider>
      </QueryClientProvider>
    )
    const retry = await screen.findByRole('button', { name: 'Retry' })
    expect(redirect).not.toHaveBeenCalled()
    expect(findButton('Save changes', true)).toBeDisabled()
    unavailable = false
    fireEvent.click(retry)
    expect(
      await screen.findByText(
        'Invalid expiration time. Choose a date or select Never.'
      )
    ).toBeVisible()
    expect(screen.queryByText('Never expires')).toBeNull()
    expect(findButton('Save changes', true)).toBeDisabled()
    expect(put).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '1 Day' }))
    await waitFor(() => expect(findButton('Save changes', true)).toBeEnabled())
    fireEvent.click(findButton('Save changes', true))
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1))
    expect(
      (put.mock.calls[0][1] as { expired_time: number }).expired_time
    ).toBeGreaterThan(0)
  })

  test.each(['close', 'save'] as const)(
    'keeps an uncached key non-expiring after %s of a key with an expiry',
    async (finish) => {
      installApiFixtures([])
      const first: ApiKey = {
        id: 1,
        name: 'expiring',
        key: '',
        status: 1,
        remain_quota: 0,
        used_quota: 0,
        unlimited_quota: true,
        expired_time: 2000000000,
        created_time: 1,
        accessed_time: 0,
        group: 'default',
        auto_groups: [],
        cross_group_retry: false,
        model_limits_enabled: false,
        model_limits: '',
        allow_ips: '',
        allow_user_quota_query: true,
      }
      const second = {
        ...first,
        id: 2,
        name: 'non-expiring',
        expired_time: -1,
      }
      let resolveDetail!: (value: { data: unknown }) => void
      const detail = new Promise<{ data: unknown }>((resolve) => {
        resolveDetail = resolve
      })
      const getFixture = apiClient.get
      const get = vi.spyOn(apiClient, 'get').mockImplementation((url) => {
        if (url === '/api/token/1') {
          return Promise.resolve({ data: { success: true, data: first } })
        }
        if (url === '/api/token/2') return detail
        return getFixture(url)
      })
      const put = vi
        .spyOn(api, 'put')
        .mockResolvedValue({ data: { success: true } })
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      })
      renderedDrawer = { queryClient }
      const close = vi.fn()
      const tree = (currentRow: ApiKey, open: boolean) => (
        <QueryClientProvider client={queryClient}>
          <I18nextProvider i18n={i18n}>
            <ApiKeysProvider>
              <ApiKeysMutateDrawer
                open={open}
                currentRow={currentRow}
                onOpenChange={close}
              />
            </ApiKeysProvider>
          </I18nextProvider>
        </QueryClientProvider>
      )
      const view = render(tree(first, true))
      await waitFor(() =>
        expect(findButton('Save changes', true)).toBeEnabled()
      )
      await waitFor(() => expect(screen.getByLabelText('Time')).toBeEnabled())

      if (finish === 'save') {
        fireEvent.click(findButton('Save changes', true))
        await waitFor(() => expect(put).toHaveBeenCalled())
        expect(put.mock.calls[0][1]).toMatchObject({
          id: 1,
          expired_time: 2000000000,
        })
      } else {
        fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0])
      }
      await waitFor(() => expect(close.mock.calls[0]?.[0]).toBe(false))
      view.rerender(tree(first, false))
      await waitFor(() =>
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      )
      view.rerender(tree(second, true))
      await waitFor(() => expect(get).toHaveBeenCalledWith('/api/token/2'))
      expect(findButton('Save changes', true)).toBeDisabled()
      await act(async () =>
        resolveDetail({ data: { success: true, data: second } })
      )
      await waitFor(() =>
        expect(findButton('Save changes', true)).toBeEnabled()
      )
      expect(
        screen.getByRole('button', { name: 'Never expires' })
      ).toBeVisible()
      expect(screen.getByLabelText('Time')).toBeDisabled()
      fireEvent.click(findButton('Save changes', true))
      await waitFor(() =>
        expect(put).toHaveBeenLastCalledWith(
          '/api/token/',
          expect.objectContaining({ id: 2, expired_time: -1 })
        )
      )
    }
  )

  test.each(['Never', 'Clear'])(
    'submits a non-expiring key when its date is cleared with %s',
    async (action) => {
      const payloads: Array<Record<string, unknown>> = []
      installApiFixtures(payloads)
      await renderCreateDrawer()
      changeInput(getControlByLabel('Name'), 'no-expiry')
      fireEvent.click(screen.getByRole('button', { name: '1 Month' }))
      expect(screen.getByLabelText('Time')).toBeEnabled()
      fireEvent.click(screen.getByRole('button', { name: action }))
      expect(
        screen.getByRole('button', { name: 'Never expires' })
      ).toBeVisible()
      expect(screen.getByLabelText('Time')).toBeDisabled()
      fireEvent.click(findButton('Save changes', true))
      await waitFor(() => expect(payloads).toHaveLength(1))
      expect(payloads[0]?.expired_time).toBe(-1)
    }
  )
})

describe('API keys mutate drawer user quota query switch', () => {
  test('sends false for a new key after the switch, which starts on, is turned off', async () => {
    const createdPayloads: Array<Record<string, unknown>> = []
    installApiFixtures(createdPayloads)
    await renderCreateDrawer()

    fireEvent.click(findButton('Advanced Settings', true))
    const quotaQuerySwitch = await screen.findByRole('switch', {
      name: 'Allow querying user quota',
    })
    expect(quotaQuerySwitch).toBeChecked()
    fireEvent.click(quotaQuerySwitch)
    expect(quotaQuerySwitch).not.toBeChecked()

    changeInput(getControlByLabel('Name'), 'no-user-quota')
    fireEvent.click(findButton('Save changes', true))
    await waitFor(() => expect(createdPayloads).toHaveLength(1))
    expect(createdPayloads[0]?.allow_user_quota_query).toBe(false)
  })

  test('renders as a centered modal dialog instead of a side sheet', async () => {
    installApiFixtures([])
    await renderCreateDrawer()

    const dialog = screen.getByRole('dialog', { name: 'Create API Key' })
    expect(dialog).toHaveAttribute('data-slot', 'dialog-content')
    expect(document.querySelector('[data-slot="sheet-content"]')).toBeNull()
  })

  test('renders model brand logos in the Model Limits dropdown options', async () => {
    installApiFixtures([])
    const baseGet = apiClient.get
    const requestedGroups: unknown[] = []
    apiClient.get = async (url, config) => {
      if (url === '/api/user/models') {
        requestedGroups.push(config)
        return {
          data: { success: true, data: ['claude-sonnet-4-6', 'gpt-5.4'] },
        }
      }
      return baseGet(url)
    }
    await renderCreateDrawer(['claude-sonnet-4-6', 'gpt-5.4'])

    fireEvent.click(findButton('Advanced Settings', true))
    const input = await screen.findByPlaceholderText(
      'Select models (empty for allow all)'
    )
    fireEvent.focus(input)
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    const option = await screen.findByText('claude-sonnet-4-6')
    expect(requestedGroups).toContainEqual({ params: { group: 'auto' } })
    expect(
      option
        .closest('[data-slot="combobox-item"]')
        ?.querySelector('[data-slot="model-logo"]')
    ).not.toBeNull()
  })
})

test('retains an exact quota unit and local seconds after switching displays', async () => {
  const payloads: Array<Record<string, unknown>> = []
  installApiFixtures(payloads)
  await renderCreateDrawer()
  changeInput(getControlByLabel('Name'), 'precise')
  fireEvent.click(screen.getByRole('button', { name: '1 Month' }))
  fireEvent.change(screen.getByLabelText('Time'), {
    target: { value: '13:22:49' },
  })
  fireEvent.click(screen.getByRole('switch', { name: 'Unlimited Quota' }))
  fireEvent.click(screen.getByRole('button', { name: 'Remaining quota units' }))
  fireEvent.change(
    screen.getByRole('spinbutton', { name: 'Remaining quota units' }),
    { target: { value: '500003' } }
  )
  fireEvent.click(screen.getByRole('button', { name: /^Quota \(/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Remaining quota units' }))
  expect(
    screen.getByRole('spinbutton', { name: 'Remaining quota units' })
  ).toHaveValue(500003)
  fireEvent.click(findButton('Save changes', true))
  await waitFor(() => expect(payloads).toHaveLength(1))
  expect(payloads[0].remain_quota).toBe(500003)
  const expiry = new Date(Number(payloads[0].expired_time) * 1000)
  expect([expiry.getHours(), expiry.getMinutes(), expiry.getSeconds()]).toEqual(
    [13, 22, 49]
  )
})
