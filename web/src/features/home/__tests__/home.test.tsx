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
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AnchorHTMLAttributes, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { ThemeProvider } from '@/context/theme-provider'
import { STATUS_QUERY_KEY } from '@/lib/status-query'
import { useAuthStore } from '@/stores/auth-store'
import { useNotificationStore } from '@/stores/notification-store'
import { useSystemConfigStore } from '@/stores/system-config-store'

import { getHomePageContent } from '../api'
import { Home } from '../index'

const navigateMock = vi.fn()

vi.mock('@tanstack/react-router', () => ({
  Link: (
    props: AnchorHTMLAttributes<HTMLAnchorElement> & {
      to?: string
      children?: ReactNode
    }
  ) => {
    const { to, children, ...rest } = props
    return (
      <a href={typeof to === 'string' ? to : '/'} {...rest}>
        {children}
      </a>
    )
  },
  useNavigate: () => navigateMock,
  useRouterState: () => ({ location: { pathname: '/' } }),
}))

vi.mock('../api', () => ({
  getHomePageContent: vi.fn(),
}))

const mockedGetHomePageContent = vi.mocked(getHomePageContent)

function renderHome(
  statusOverrides: Record<string, unknown> = {},
  notice = ''
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  queryClient.setQueryData(['notice'], { success: true, data: notice })
  queryClient.setQueryData(STATUS_QUERY_KEY, {
    docs_link: 'https://docs.example.test',
    ...statusOverrides,
  })

  return render(
    <ThemeProvider defaultTheme='light'>
      <QueryClientProvider client={queryClient}>
        <Home />
      </QueryClientProvider>
    </ThemeProvider>
  )
}

beforeEach(() => {
  localStorage.clear()
  navigateMock.mockReset()
  useAuthStore.getState().auth.reset('complete')
  useSystemConfigStore.getState().setConfig({
    systemName: 'New API',
    logo: '/logo.png',
    footerHtml: undefined,
  })
  mockedGetHomePageContent.mockResolvedValue({ success: true, data: '' })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  useNotificationStore.setState(useNotificationStore.getInitialState(), true)
  localStorage.clear()
  useAuthStore.getState().auth.reset('complete')
  useSystemConfigStore.getState().setConfig({
    systemName: 'New API',
    logo: '/logo.png',
    footerHtml: undefined,
  })
})

describe('Home page', () => {
  test('renders editorial sections, dynamic origin, and native multi-protocol switching', async () => {
    const user = userEvent.setup()
    renderHome()

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          level: 1,
          name: 'Genius is 1% inspiration, plus 99% Token',
        })
      ).toBeInTheDocument()
    })

    // Default brand name falls back to PurplePolaris when systemName is default
    expect(screen.getAllByText('PurplePolaris').length).toBeGreaterThan(0)

    // Unauthenticated header shows sign-in/sign-up capsule and closing CTA banner
    expect(screen.getByText('Sign in / Sign up')).toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: 'Rankings' })
    ).not.toBeInTheDocument()
    expect(document.querySelector('#closingCta')).not.toBeNull()

    // Dynamic window.location.origin is reflected in onboarding & code card
    const origin = window.location.origin.replace(/\/+$/, '')
    expect(screen.getByText(`BASE_URL = ${origin}/v1`)).toBeInTheDocument()

    // Default selected model is Claude -> Anthropic Messages Native
    expect(screen.getByText('POST /v1/messages')).toBeInTheDocument()
    expect(screen.getByText('Anthropic Messages Native')).toBeInTheDocument()

    // Switch to GPT -> OpenAI Responses Native
    await user.click(screen.getByRole('button', { name: 'gpt-6.3-astra' }))
    expect(screen.getByText('POST /v1/responses')).toBeInTheDocument()
    expect(screen.getByText('OpenAI Responses Native')).toBeInTheDocument()

    // Switch to Gemini -> Google Gemini Native
    await user.click(screen.getByRole('button', { name: 'gemini-4-carbon' }))
    expect(
      screen.getByText('POST /v1beta/models/gemini-4-carbon:generateContent')
    ).toBeInTheDocument()
    expect(screen.getByText('Google Gemini Native')).toBeInTheDocument()

    // Switch to DeepSeek & cURL -> OpenAI Chat Completions
    await user.click(screen.getByRole('button', { name: 'deepseek-v4-pro' }))
    await user.click(screen.getByRole('tab', { name: 'cURL' }))
    expect(screen.getByText('POST /v1/chat/completions')).toBeInTheDocument()
    expect(screen.getByText('OpenAI Compatible')).toBeInTheDocument()

    // All 12 AI harness & client cards render
    expect(screen.getByText('Claude Code')).toBeInTheDocument()
    expect(screen.getByText('Codex')).toBeInTheDocument()
    expect(screen.getByText('Gemini CLI')).toBeInTheDocument()
    expect(screen.getByText('DeepSeek Harness')).toBeInTheDocument()
    expect(screen.getByText('Open WebUI')).toBeInTheDocument()

    // Grounded gateway capability metrics render without inflated SLA or zero-retention claims
    const statsStrip = screen.getByLabelText('Gateway capability highlights')
    expect(statsStrip).toHaveTextContent('40+')
    expect(statsStrip).toHaveTextContent(
      'Upstream providers and model ecosystems'
    )
    expect(statsStrip).toHaveTextContent(
      'Native API protocols with official SDK support'
    )
    expect(statsStrip).toHaveTextContent('Unified API key and billing ledger')
    expect(statsStrip).toHaveTextContent(
      'Code rewrites — just change your Base URL'
    )
    expect(screen.getByText('Auto Failover')).toBeInTheDocument()
    expect(screen.getByText('Weighted Routing')).toBeInTheDocument()
    expect(screen.getByText('Scoped keys & quota controls')).toBeInTheDocument()
    expect(screen.queryByText(/99\.9%/)).not.toBeInTheDocument()
    expect(screen.queryByText(/< 50ms/)).not.toBeInTheDocument()
    expect(screen.queryByText('Zero prompt retention')).not.toBeInTheDocument()
  })

  test('switches multi-model comparison scenarios and opens font license dialog', async () => {
    const user = userEvent.setup()
    renderHome()

    await waitFor(() => {
      expect(screen.getByText('Code Refactoring')).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /System Design/i }))
    expect(
      screen.getByText(
        'How should a high-concurrency AI gateway handle seamless failover when an upstream route hits 429 rate limits?'
      )
    ).toBeInTheDocument()

    // Open Font License dialog via shared Dialog component
    await user.click(
      screen.getByRole('button', { name: 'Font License (SIL OFL 1.1)' })
    )
    expect(
      await screen.findByText(/SIL OPEN FONT LICENSE Version 1\.1/i)
    ).toBeInTheDocument()
  })

  test('shows user avatar + Console link and hides closing CTA when authenticated', async () => {
    useAuthStore.getState().auth.setUser({
      id: 1,
      username: 'alice',
      display_name: 'Alice',
      role: 1,
    })

    renderHome()

    await waitFor(() => {
      expect(screen.getAllByText('Console').length).toBeGreaterThan(0)
    })

    expect(screen.queryByText('Sign in / Sign up')).not.toBeInTheDocument()
    expect(
      screen.getAllByRole('link', { name: 'Rankings' }).length
    ).toBeGreaterThan(0)
    expect(screen.getByText('A')).toBeInTheDocument()
    expect(document.querySelector('#closingCta')).toBeNull()
  })

  test('preserves custom admin-configured markdown home page content', async () => {
    mockedGetHomePageContent.mockResolvedValue({
      success: true,
      data: '# Custom Gateway Landing',
    })

    renderHome()

    await waitFor(() => {
      expect(screen.getByText('Custom Gateway Landing')).toBeInTheDocument()
    })
    expect(document.querySelector('.home-atelier')).toBeNull()
  })
})

test('sends preferences to a late listener, handles ready only from this frame and cancels retries', async () => {
  mockedGetHomePageContent.mockResolvedValue({
    success: true,
    data: 'https://page.example/home',
  })
  const view = renderHome()
  const frame = await screen.findByTitle<HTMLIFrameElement>('Custom Home Page')
  expect(frame.getAttribute('sandbox')).not.toContain('allow-same-origin')
  expect(frame.getAttribute('sandbox')).toContain(
    'allow-top-navigation-by-user-activation'
  )
  const target = frame.contentWindow
  if (!target) throw new Error('Expected the public page frame window')
  const post = vi.spyOn(target, 'postMessage').mockImplementation(() => {})
  vi.useFakeTimers()
  fireEvent.load(frame)
  post.mockClear()
  act(() => {
    vi.advanceTimersByTime(2000)
  })
  post.mockClear()
  act(() => {
    vi.advanceTimersByTime(1000)
  })
  expect(post).toHaveBeenCalledWith(
    { lang: expect.any(String), themeMode: 'light' },
    '*'
  )
  post.mockClear()
  const ready = (source: Window) =>
    fireEvent(
      window,
      new MessageEvent('message', {
        source,
        data: { type: 'newapi:custom-home:ready' },
      })
    )
  ready(window)
  expect(post).not.toHaveBeenCalled()
  ready(target)
  expect(post).toHaveBeenCalledTimes(1)
  act(() => {
    vi.advanceTimersByTime(7000)
  })
  expect(post).toHaveBeenCalledTimes(1)
  fireEvent.load(frame)
  post.mockClear()
  view.unmount()
  ready(target)
  act(() => {
    vi.advanceTimersByTime(7000)
  })
  expect(post).not.toHaveBeenCalled()
})

test('shows a configured notice once per visit or closes it for the local day', async () => {
  const user = userEvent.setup()
  mockedGetHomePageContent.mockResolvedValue({ success: true, data: '# Home' })
  const visit = renderHome({}, ' Scheduled maintenance ')
  const dialog = await screen.findByRole('dialog', { name: 'System Notice' })
  expect(dialog).toHaveTextContent('Scheduled maintenance')
  expect(useNotificationStore.getState().lastReadNotice).toBe(
    'Scheduled maintenance'
  )
  await user.keyboard('{Escape}')
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  )
  expect(useNotificationStore.getState().isNoticeClosed()).toBe(false)
  visit.unmount()
  const next = renderHome({}, 'Scheduled maintenance')
  await user.click(await screen.findByRole('button', { name: 'Close Today' }))
  expect(useNotificationStore.getState().isNoticeClosed()).toBe(true)
  next.unmount()
  renderHome({}, 'Scheduled maintenance')
  await screen.findByText('Home', { selector: 'h1' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  act(() => {
    useNotificationStore.getState().setClosedUntilDate('yesterday')
  })
  expect(
    await screen.findByRole('dialog', { name: 'System Notice' })
  ).toBeInTheDocument()
})

test('a trusted external homepage gets its own storage inside a restricted frame', async () => {
  mockedGetHomePageContent.mockResolvedValue({
    success: true,
    data: 'https://pages.example/welcome',
    trusted_origin: 'https://pages.example',
  })
  renderHome()
  const frame = await screen.findByTitle<HTMLIFrameElement>('Custom Home Page')
  expect(frame.srcdoc).toContain('frame-src https://pages.example')
})

test.each([
  [window.location.origin, window.location.origin],
  ['https://pages.example.invalid/', 'https://pages.example'],
  ['http://pages.example/', 'http://pages.example'],
  ['https://admin@pages.example/', 'https://pages.example'],
])(
  'keeps %s isolated if the origin does not qualify',
  async (data, trusted_origin) => {
    mockedGetHomePageContent.mockResolvedValue({
      success: true,
      data,
      trusted_origin,
    })
    renderHome()
    const frame =
      await screen.findByTitle<HTMLIFrameElement>('Custom Home Page')
    expect(frame.getAttribute('sandbox')).not.toContain('allow-same-origin')
    expect(frame.srcdoc).toBeFalsy()
  }
)
