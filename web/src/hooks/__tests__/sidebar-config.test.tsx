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
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { checkIsActive } from '@/components/layout/lib/url-utils'
import { invalidateModelPricing } from '@/features/model-pricing/api'
import { SettingsPageProvider } from '@/features/system-settings/components/settings-page-context'
import {
  parseSidebarModulesAdmin,
  serializeSidebarModulesAdmin,
} from '@/features/system-settings/maintenance/config'
import { SidebarModulesSection } from '@/features/system-settings/maintenance/sidebar-modules-section'
import {
  MODEL_PRICING_ISSUES_QUERY_KEY,
  type ModelPricingIssue,
} from '@/features/system-settings/models/pricing-issues'
import { api } from '@/lib/api'
import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

import { useSidebarConfig } from '../use-sidebar-config'
import { useSidebarData } from '../use-sidebar-data'
import { useSidebarView } from '../use-sidebar-view'

beforeEach(() => {
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAuthStore.getState().auth.reset()
})

function sidebarFor(
  admin?: object,
  user?: object,
  canConfigure = true,
  extraStatus?: Record<string, unknown>
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  client.setQueryData(['status'], {
    SidebarModulesAdmin: admin ? JSON.stringify(admin) : '',
    ...extraStatus,
  })
  useAuthStore.getState().auth.setUser({
    id: 1,
    username: 'alice',
    role: 1,
    permissions: { sidebar_settings: canConfigure },
    sidebar_modules: user ? JSON.stringify(user) : '',
  })
  function Wrapper(props: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        {props.children}
      </QueryClientProvider>
    )
  }
  const result = renderHook(
    () => useSidebarConfig(useSidebarData().navGroups),
    { wrapper: Wrapper }
  )
  return result
}

describe('security sidebar visibility', () => {
  it('old configurations show Security & Access immediately after Profile and keep Keys', () => {
    const { result } = sidebarFor(
      { personal: { enabled: true, personal: true, topup: true } },
      { personal: { enabled: true, personal: true } }
    )
    expect(
      result.current
        .find((group) => group.id === 'personal')
        ?.items.map((item) => item.title)
    ).toEqual(['Wallet', 'Profile', 'Security & Access'])
    expect(
      result.current
        .flatMap((group) => group.items)
        .some((item) => item.title === 'Keys')
    ).toBe(true)
  })
  it.each([
    [{ personal: { enabled: true, security: false } }, undefined],
    [{ personal: { enabled: false } }, { personal: { security: true } }],
    [undefined, { personal: { enabled: true, security: false } }],
    [undefined, { personal: { enabled: false } }],
  ])(
    'admin or user disablement hides Security & Access (%j, %j)',
    (admin, user) => {
      const { result } = sidebarFor(admin, user)
      expect(
        result.current
          .flatMap((group) => group.items)
          .some((item) => item.title === 'Security & Access')
      ).toBe(false)
    }
  )
  it('users without sidebar configuration permission retain the admin view', () => {
    const { result } = sidebarFor(
      undefined,
      { personal: { security: false } },
      false
    )
    expect(
      result.current
        .flatMap((group) => group.items)
        .some((item) => item.title === 'Security & Access')
    ).toBe(true)
  })
})

describe('logs drill-in sidebar view and audit visibility', () => {
  function LogsSidebarProbe() {
    const { view, navGroups } = useSidebarView()
    const items = navGroups.flatMap((group) => group.items)
    return (
      <div>
        <div data-testid='view-id'>{view?.id ?? 'root'}</div>
        <div data-testid='view-title'>{view?.title ?? ''}</div>
        <ul aria-label='Logs entries'>
          {items.map((item) => (
            <li key={item.title} data-url={item.url}>
              {item.title}
            </li>
          ))}
        </ul>
      </div>
    )
  }

  async function renderLogsView(
    path: string,
    adminConfig?: object,
    userConfig?: object
  ) {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    client.setQueryData(['status'], {
      SidebarModulesAdmin: adminConfig ? JSON.stringify(adminConfig) : '',
    })
    useAuthStore.getState().auth.setUser({
      id: 1,
      username: 'alice',
      role: 1,
      permissions: { sidebar_settings: true },
      sidebar_modules: userConfig ? JSON.stringify(userConfig) : '',
    })
    const router = createRouter({
      routeTree: createRootRoute({ component: LogsSidebarProbe }),
      history: createMemoryHistory({ initialEntries: [path] }),
    })
    await router.load()
    render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    )
  }

  it('consolidates root General entries into four drill-in workspaces ending with Logs', () => {
    const { result } = sidebarFor()
    const general = result.current.find((group) => group.id === 'general')

    expect(general?.items.map((item) => item.title)).toEqual([
      'Messages',
      'Analytics',
      'Keys',
      'Logs',
    ])
    expect(
      general?.items.every((item) => 'drillIn' in item && item.drillIn === true)
    ).toBe(true)
  })

  it('routes the root Logs entry to the first enabled log section and hides it when all four are disabled', () => {
    const { result: drawingOnly } = sidebarFor({
      console: {
        enabled: true,
        log: false,
        task: false,
        midjourney: true,
        audit: false,
      },
    })
    expect(
      drawingOnly.current
        .find((group) => group.id === 'general')
        ?.items.find((item) => item.title === 'Logs')?.url
    ).toBe('/usage-logs/task')

    const { result: auditOnly } = sidebarFor({
      console: {
        enabled: true,
        log: false,
        task: false,
        midjourney: false,
        audit: true,
      },
    })
    const logsItem = auditOnly.current
      .find((group) => group.id === 'general')
      ?.items.find((item) => item.title === 'Logs')
    expect(logsItem).toMatchObject({
      title: 'Logs',
      url: '/usage-logs/audit',
    })

    const { result: allOff } = sidebarFor({
      console: {
        enabled: true,
        log: false,
        task: false,
        midjourney: false,
        audit: false,
      },
    })
    expect(
      allOff.current
        .flatMap((group) => group.items)
        .some((item) => item.title === 'Logs')
    ).toBe(false)
  })

  it.each([
    '/usage-logs/common',
    '/usage-logs/task',
    '/usage-logs/api-access',
    '/usage-logs/audit',
  ])(
    'activates the Logs drill-in view on %s with Model Calls, Media Tasks, API Access Logs, and Console Audit entries',
    async (path) => {
      await renderLogsView(path)
      expect(await screen.findByTestId('view-id')).toHaveTextContent('logs')
      expect(screen.getByTestId('view-title')).toHaveTextContent('Logs')

      const entries = [
        ...screen
          .getByRole('list', { name: 'Logs entries' })
          .querySelectorAll('li'),
      ]
      expect(entries.map((el) => el.textContent)).toEqual([
        'Model Calls',
        'Media Tasks',
        'API Access Logs',
        'Console Audit',
      ])
      expect(entries.map((el) => el.getAttribute('data-url'))).toEqual([
        '/usage-logs/common',
        '/usage-logs/task',
        '/usage-logs/api-access',
        '/usage-logs/audit',
      ])

      const activeUrls = entries
        .map((el) => ({
          title: el.textContent ?? '',
          url: el.getAttribute('data-url') ?? '',
        }))
        .filter((item) => checkIsActive(path, item))
        .map((item) => item.url)
      expect(activeUrls).toEqual([path])
    }
  )

  it.each(['/usage-logs/drawing', '/playground'])(
    'keeps the MjProxy-only shortcut routed to unified Media Tasks on %s',
    async (path) => {
      await renderLogsView(path, {
        console: { enabled: true, log: true, task: false, midjourney: true },
      })
      expect(await screen.findByText('Model Calls')).toHaveAttribute(
        'data-url',
        '/usage-logs/common'
      )
      expect(screen.getByText('Media Tasks')).toHaveAttribute(
        'data-url',
        '/usage-logs/task'
      )
    }
  )

  it('admin settings default Console Audit and API Access Logs to visible and hide both when audit is disabled', async () => {
    const config = parseSidebarModulesAdmin(
      '{"console":{"enabled":true,"log":true}}'
    )
    expect(config.console.audit).toBe(true)
    config.console.audit = false
    const saved = parseSidebarModulesAdmin(serializeSidebarModulesAdmin(config))

    await renderLogsView('/usage-logs/common', saved)
    const titles = [
      ...screen
        .getByRole('list', { name: 'Logs entries' })
        .querySelectorAll('li'),
    ].map((el) => el.textContent)
    expect(titles).not.toContain('Console Audit')
    expect(titles).not.toContain('API Access Logs')
    expect(titles).toContain('Model Calls')
  })

  it.each([
    [{ console: { enabled: true, audit: false } }, undefined],
    [{ console: { enabled: false } }, { console: { audit: true } }],
    [undefined, { console: { enabled: true, audit: false } }],
    [undefined, { console: { enabled: false } }],
  ])(
    'admin and personal visibility rules can hide Console Audit inside Logs view (%j, %j)',
    async (admin, user) => {
      await renderLogsView('/usage-logs/common', admin, user)
      const titles = [
        ...screen
          .getByRole('list', { name: 'Logs entries' })
          .querySelectorAll('li'),
      ].map((el) => el.textContent)
      expect(titles).not.toContain('Console Audit')
      expect(titles).not.toContain('API Access Logs')
    }
  )

  it('hiding Model Calls does not hide the independently configured Console Audit entry', async () => {
    await renderLogsView('/usage-logs/audit', {
      console: { enabled: true, log: false },
    })
    const titles = [
      ...screen
        .getByRole('list', { name: 'Logs entries' })
        .querySelectorAll('li'),
    ].map((el) => el.textContent)
    expect(titles).not.toContain('Model Calls')
    expect(titles).toContain('Console Audit')
  })
})

describe('model pricing badge', () => {
  function issue(modelName: string, pluginKey: string): ModelPricingIssue {
    return {
      model_name: modelName,
      plugin_key: pluginKey,
      plugin_name: pluginKey,
      reason: 'unconfigured',
    }
  }

  /** Lists the sidebar entries of the current view that carry a badge. */
  function BadgedEntries() {
    const { navGroups } = useSidebarView()
    const entries = navGroups
      .flatMap((group) => group.items)
      .flatMap((item) => [item, ...(item.items ?? [])])
      .filter((item) => item.badge)
    return (
      <ul aria-label='Badged entries'>
        {entries.map((item) => (
          <li key={item.title}>{`${item.title}: ${item.badge}`}</li>
        ))}
      </ul>
    )
  }

  async function renderSidebar(
    path: string,
    role: number,
    issues: () => ModelPricingIssue[]
  ) {
    const get = vi.spyOn(api, 'get').mockImplementation(async (url) => ({
      data: {
        success: true,
        data: url === '/api/option/model_pricing/issues' ? issues() : {},
      },
    }))
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    client.setQueryData(['status'], { SidebarModulesAdmin: '' })
    useAuthStore.getState().auth.setUser({ id: 1, username: 'root', role })
    const router = createRouter({
      routeTree: createRootRoute({ component: BadgedEntries }),
      history: createMemoryHistory({ initialEntries: [path] }),
    })
    await router.load()
    render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    )
    return { client, get }
  }

  function badgedEntries() {
    return screen
      .getByRole('list', { name: 'Badged entries' })
      .querySelectorAll('li')
  }

  it('counts each task model once on the System Settings entry of the main sidebar', async () => {
    await renderSidebar('/dashboard/overview', ROLE.SUPER_ADMIN, () => [
      issue('kling-v3', 'kling'),
      issue('shared-video', 'alpha'),
      issue('shared-video', 'beta'),
    ])

    expect(await screen.findByText('System Settings: 2')).toBeInTheDocument()
    expect(badgedEntries()).toHaveLength(1)
  })

  it('inside System Settings shows the count on Billing & Payment and Model Pricing', async () => {
    await renderSidebar('/system-settings/site', ROLE.SUPER_ADMIN, () => [
      issue('kling-v3', 'kling'),
    ])

    expect(await screen.findByText('Model Pricing: 1')).toBeInTheDocument()
    expect(screen.getByText('Billing & Payment: 1')).toBeInTheDocument()
    expect(badgedEntries()).toHaveLength(2)
  })

  it('follows plugin changes and saved prices without a page reload', async () => {
    let issues = [issue('kling-v3', 'kling')]
    const { client } = await renderSidebar(
      '/dashboard/overview',
      ROLE.SUPER_ADMIN,
      () => issues
    )
    await screen.findByText('System Settings: 1')

    // A plugin action refreshes the count it may have changed.
    issues = [issue('kling-v3', 'kling'), issue('vidu-q3', 'vidu')]
    await act(() =>
      client.invalidateQueries({ queryKey: MODEL_PRICING_ISSUES_QUERY_KEY })
    )
    expect(await screen.findByText('System Settings: 2')).toBeInTheDocument()

    // Every pricing save runs this invalidation.
    issues = []
    await act(() => invalidateModelPricing(client))
    await waitFor(() => expect(badgedEntries()).toHaveLength(0))
  })

  it('never asks for the count below the super administrator role', async () => {
    const { get } = await renderSidebar(
      '/dashboard/overview',
      ROLE.ADMIN,
      () => [issue('kling-v3', 'kling')]
    )

    expect(
      await screen.findByRole('list', { name: 'Badged entries' })
    ).toBeInTheDocument()
    expect(get).not.toHaveBeenCalledWith('/api/option/model_pricing/issues')
    expect(badgedEntries()).toHaveLength(0)
  })
})

describe('keys drill-in sidebar view', () => {
  function KeysSidebarProbe() {
    const { view, navGroups } = useSidebarView()
    const items = navGroups.flatMap((group) => group.items)
    return (
      <div>
        <div data-testid='view-id'>{view?.id ?? 'root'}</div>
        <div data-testid='view-title'>{view?.title ?? ''}</div>
        <ul aria-label='Keys entries'>
          {items.map((item) => (
            <li key={item.title} data-url={item.url}>
              {item.title}
            </li>
          ))}
        </ul>
      </div>
    )
  }

  async function renderKeysView(path: string, adminConfig?: object) {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    client.setQueryData(['status'], {
      SidebarModulesAdmin: adminConfig ? JSON.stringify(adminConfig) : '',
    })
    useAuthStore.getState().auth.setUser({ id: 1, username: 'alice', role: 1 })
    const router = createRouter({
      routeTree: createRootRoute({ component: KeysSidebarProbe }),
      history: createMemoryHistory({ initialEntries: [path] }),
    })
    await router.load()
    render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    )
  }

  it.each(['/keys', '/keys/access'])(
    'activates the Keys drill-in view on %s with Model API Keys and Admin Keys entries',
    async (path) => {
      await renderKeysView(path)
      expect(await screen.findByTestId('view-id')).toHaveTextContent('keys')
      expect(screen.getByTestId('view-title')).toHaveTextContent('Keys')

      const entries = [
        ...screen
          .getByRole('list', { name: 'Keys entries' })
          .querySelectorAll('li'),
      ]
      expect(entries.map((el) => el.textContent)).toEqual([
        'Model API Keys',
        'Admin Keys',
      ])
      expect(entries.map((el) => el.getAttribute('data-url'))).toEqual([
        '/keys',
        '/keys/access',
      ])

      const activeUrls = entries
        .map((el) => ({
          title: el.textContent ?? '',
          url: el.getAttribute('data-url') ?? '',
        }))
        .filter((item) => checkIsActive(path, item))
        .map((item) => item.url)
      expect(activeUrls).toEqual([path])
    }
  )

  it('hides both Keys entries when console.token is disabled by admin', async () => {
    await renderKeysView('/keys/access', {
      console: { enabled: true, token: false },
    })
    expect(await screen.findByTestId('view-id')).toHaveTextContent('keys')
    expect(
      screen.getByRole('list', { name: 'Keys entries' }).querySelectorAll('li')
    ).toHaveLength(0)
  })
})

describe('platform horizontal navigation entries in sidebar', () => {
  it('exposes enabled HeaderNavModules links under Platform and omits Home, Console, and Developer Docs', () => {
    const { result } = sidebarFor()
    const platform = result.current.find((group) => group.id === 'platform')

    expect(platform?.title).toBe('Platform')
    expect(platform?.items).toEqual([
      expect.objectContaining({ title: 'Model Square', url: '/pricing' }),
      expect.objectContaining({ title: 'Rankings', url: '/rankings' }),
      expect.objectContaining({ title: 'About', url: '/about' }),
    ])
    expect(platform?.items.some((item) => item.title === 'Home')).toBe(false)
    expect(platform?.items.some((item) => item.title === 'Console')).toBe(false)
    expect(
      platform?.items.some((item) => item.title === 'Developer Docs')
    ).toBe(false)
  })

  it('respects HeaderNavModules toggles for Platform sidebar links', () => {
    const { result } = sidebarFor(undefined, undefined, true, {
      HeaderNavModules: JSON.stringify({
        home: true,
        console: true,
        pricing: { enabled: true, requireAuth: false },
        rankings: { enabled: false, requireAuth: false },
        docs: true,
        about: true,
      }),
    })
    const platform = result.current.find((group) => group.id === 'platform')

    expect(platform?.items.map((item) => [item.title, item.url])).toEqual([
      ['Model Square', '/pricing'],
      ['About', '/about'],
    ])
  })

  it('omits the Platform group completely when all sidebar-mapped horizontal nav modules are disabled', () => {
    const { result } = sidebarFor(undefined, undefined, true, {
      HeaderNavModules: JSON.stringify({
        home: true,
        console: true,
        pricing: { enabled: false, requireAuth: false },
        rankings: { enabled: false, requireAuth: false },
        docs: true,
        about: false,
      }),
    })

    expect(
      result.current.find((group) => group.id === 'platform')
    ).toBeUndefined()
  })
})

it('shows one Media Tasks switch and saves both legacy sidebar keys together', async () => {
  const user = userEvent.setup()
  const config = parseSidebarModulesAdmin(
    '{"console":{"enabled":true,"task":false,"midjourney":true}}'
  )
  const client = new QueryClient()
  const put = vi
    .spyOn(api, 'put')
    .mockResolvedValue({ data: { success: true } })
  const actions = document.createElement('div')
  document.body.append(actions)
  try {
    render(
      <QueryClientProvider client={client}>
        <SettingsPageProvider actionsContainer={actions}>
          <SidebarModulesSection
            config={config}
            initialSerialized={serializeSidebarModulesAdmin(config)}
          />
        </SettingsPageProvider>
      </QueryClientProvider>
    )
    expect(screen.queryByRole('switch', { name: 'MjProxy' })).toBeNull()
    const media = screen.getByRole('switch', { name: 'Media Tasks' })
    expect(media).toBeChecked()
    await user.click(media)
    expect(media).not.toBeChecked()
    await user.click(
      screen.getByRole('button', { name: 'Save sidebar modules' })
    )
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1))
    const update = put.mock.calls[0][1] as { value: string }
    expect(JSON.parse(update.value).console).toMatchObject({
      task: false,
      midjourney: false,
      enabled: true,
    })
  } finally {
    put.mockRestore()
    actions.remove()
    client.clear()
  }
})
