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
  flexRender,
  getCoreRowModel,
  useReactTable,
} from '@tanstack/react-table'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { usageLogSchema, type UsageLog } from '../../data/schema'
import { useCommonLogsColumns } from '../columns/common-logs-columns'
import { UsageLogsMobileList } from '../usage-logs-mobile-card'
import { UsageLogsProvider, useUsageLogsContext } from '../usage-logs-provider'

vi.mock('@/lib/lobe-icon', () => ({
  getLobeIcon: (name: string) => (
    <span data-testid='client-lobe-icon' data-icon={name} />
  ),
}))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const sampleLog: UsageLog = usageLogSchema.parse({
  id: 1,
  user_id: 2,
  created_at: 1788840000,
  type: 2,
  content: '',
  model_name: 'claude-sonnet-4-6',
  username: 'dev-user',
  channel: 1,
  channel_name: 'Anthropic Main',
  token_name: 'claude-code-key',
  group: 'claude',
  quota: 1000,
  use_time: 2,
  prompt_tokens: 120,
  completion_tokens: 80,
  ip: '203.0.113.42',
  other: JSON.stringify({
    model_price: 0.01,
    client_info: {
      key: 'claude_code',
      name: 'Claude Code',
      surface: 'cli',
      surface_tag: 'CLI',
      version: '2.1.76',
      category: 'harness',
      user_agent: 'claude-cli/2.1.76 (external, cli)',
      originator: 'cli',
    },
  }),
})

function DesktopFixture(props: { logs: UsageLog[] }) {
  const columns = useCommonLogsColumns(true, false)
  const context = useUsageLogsContext()
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: props.logs,
    columns,
    getCoreRowModel: getCoreRowModel(),
  })

  return (
    <>
      <button type='button' onClick={() => context.setSensitiveVisible(false)}>
        Hide sensitive
      </button>
      <table>
        <thead>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((header) => (
                <th key={header.id}>
                  {flexRender(
                    header.column.columnDef.header,
                    header.getContext()
                  )}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr key={row.id}>
              {row.getVisibleCells().map((cell) => (
                <td key={cell.id}>
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

function MobileFixture(props: { logs: UsageLog[] }) {
  const columns = useCommonLogsColumns(false, false)
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: props.logs,
    columns,
    getCoreRowModel: getCoreRowModel(),
  })
  return <UsageLogsMobileList table={table} logCategory='common' />
}

function renderWithProviders(node: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <UsageLogsProvider>{node}</UsageLogsProvider>
    </QueryClientProvider>
  )
}

describe('model call client harness and IP display', () => {
  it('renders harness logo, client name, copyable IP, and details metadata', async () => {
    const user = userEvent.setup()
    renderWithProviders(<DesktopFixture logs={[sampleLog]} />)

    const clientText = screen.getByText('Claude Code')
    expect(clientText).toBeVisible()
    const clientBadge = clientText.closest(
      '[data-slot="status-badge"]'
    ) as HTMLElement
    expect(within(clientBadge).getByTestId('client-lobe-icon')).toHaveAttribute(
      'data-icon',
      'ClaudeCode.Color'
    )
    expect(screen.getByText('203.0.113.42')).toBeVisible()

    // Open details dialog to verify version, originator, user-agent, and IP
    await user.click(screen.getByTitle('Click to view full details'))
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByText('Claude Code')).toBeVisible()
    expect(dialog.getByText('v2.1.76')).toBeVisible()
    expect(dialog.getByText('203.0.113.42')).toBeVisible()
    expect(dialog.getByText('claude-cli/2.1.76 (external, cli)')).toBeVisible()
  })

  it('masks IP when privacy mode is enabled while keeping harness visible', async () => {
    const user = userEvent.setup()
    renderWithProviders(<DesktopFixture logs={[sampleLog]} />)

    await user.click(screen.getByRole('button', { name: 'Hide sensitive' }))
    expect(screen.queryByText('203.0.113.42')).not.toBeInTheDocument()
    expect(screen.getByText('Claude Code')).toBeVisible()
  })

  it('shows client and IP fields on mobile card and reveals User-Agent on tap', async () => {
    const user = userEvent.setup()
    renderWithProviders(<MobileFixture logs={[sampleLog]} />)

    expect(
      screen.getByRole('button', { name: 'Client: Claude Code (CLI) v2.1.76' })
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'IP: 203.0.113.42' })
    ).toBeVisible()

    await user.click(
      screen.getByRole('button', { name: 'Client: Claude Code (CLI) v2.1.76' })
    )
    const dialog = within(await screen.findByRole('dialog', { name: 'Client' }))
    expect(dialog.getByText('Claude Code (CLI) v2.1.76')).toBeVisible()
    expect(dialog.getByText('claude-cli/2.1.76 (external, cli)')).toBeVisible()
  })

  it('distinguishes Codex CLI, IDE plugin, and Desktop app surfaces', () => {
    const codexLogs: UsageLog[] = [
      {
        ...sampleLog,
        id: 10,
        other: JSON.stringify({
          client_info: {
            key: 'codex',
            name: 'Codex',
            surface: 'cli',
            surface_tag: 'CLI',
          },
        }),
      },
      {
        ...sampleLog,
        id: 11,
        other: JSON.stringify({
          client_info: {
            key: 'codex',
            name: 'Codex',
            surface: 'ide',
            surface_tag: 'VS Code',
          },
        }),
      },
      {
        ...sampleLog,
        id: 12,
        other: JSON.stringify({
          client_info: {
            key: 'codex',
            name: 'Codex',
            surface: 'desktop',
            surface_tag: 'Desktop',
          },
        }),
      },
    ]

    renderWithProviders(<DesktopFixture logs={codexLogs} />)
    expect(screen.getAllByText('Codex')).toHaveLength(3)
    expect(screen.getByText('CLI')).toBeVisible()
    expect(screen.getByText('VS Code')).toBeVisible()
    expect(screen.getByText('Desktop')).toBeVisible()
  })

  it('displays model-specific reasoning effort representations across providers', () => {
    const reasoningLogs: UsageLog[] = [
      {
        ...sampleLog,
        id: 16,
        model_name: 'gpt-6.3-astra',
        other: JSON.stringify({
          reasoning_info: {
            mode: 'persistent',
            deadline: '24h',
            source: 'reasoning.persistent',
          },
        }),
      },
      {
        ...sampleLog,
        id: 17,
        model_name: 'gpt-6.3-astra',
        other: JSON.stringify({
          reasoning_effort: 'ultra',
          reasoning_info: { effort: 'ultra', source: 'reasoning.effort' },
        }),
      },
      {
        ...sampleLog,
        id: 18,
        model_name: 'gpt-6.2-astra',
        other: JSON.stringify({
          reasoning_effort: 'xhigh',
          reasoning_info: {
            mode: 'pro',
            effort: 'xhigh',
            source: 'reasoning.mode',
          },
        }),
      },
      {
        ...sampleLog,
        id: 19,
        model_name: 'gpt-6.3-astra',
        other: JSON.stringify({
          reasoning_effort: 'max',
          reasoning_info: { effort: 'max', source: 'reasoning.effort' },
        }),
      },
      {
        ...sampleLog,
        id: 20,
        model_name: 'gpt-5.4',
        other: JSON.stringify({
          reasoning_effort: 'xhigh',
          reasoning_info: { effort: 'xhigh', source: 'reasoning.effort' },
        }),
      },
      {
        ...sampleLog,
        id: 21,
        model_name: 'claude-opus-4-6',
        other: JSON.stringify({
          reasoning_effort: 'high',
          reasoning_info: {
            mode: 'adaptive',
            effort: 'high',
            source: 'output_config',
          },
        }),
      },
      {
        ...sampleLog,
        id: 22,
        model_name: 'claude-sonnet-4-5',
        other: JSON.stringify({
          reasoning_info: {
            mode: 'enabled',
            budget_tokens: 16000,
            source: 'thinking_budget',
          },
        }),
      },
      {
        ...sampleLog,
        id: 23,
        model_name: 'gemini-2.5-pro',
        other: JSON.stringify({
          reasoning_info: {
            mode: 'dynamic',
            budget_tokens: -1,
            source: 'thinking_budget',
          },
        }),
      },
      {
        ...sampleLog,
        id: 24,
        model_name: 'deepseek-r1',
        other: JSON.stringify({
          reasoning_info: { mode: 'enabled', source: 'enable_thinking' },
        }),
      },
      {
        ...sampleLog,
        id: 25,
        model_name: 'gpt-5.4-mini',
        other: JSON.stringify({
          reasoning_effort: 'low',
        }),
      },
    ]

    renderWithProviders(<DesktopFixture logs={reasoningLogs} />)
    expect(screen.getByText('Persistent · 24h')).toBeVisible()
    expect(screen.getByText('ultra')).toBeVisible()
    expect(screen.getByText('Pro · xhigh')).toBeVisible()
    expect(screen.getByText('max')).toBeVisible()
    expect(screen.getByText('xhigh')).toBeVisible()
    expect(screen.getByText('Adaptive · high')).toBeVisible()
    expect(screen.getByText('16K')).toBeVisible()
    expect(screen.getByText('Dynamic')).toBeVisible()
    expect(screen.getByText('On')).toBeVisible()
    expect(screen.getByText('low')).toBeVisible()
  })

  it('shows group name with non-clipped line height and displays 1x and custom group multipliers', () => {
    const groupLogs: UsageLog[] = [
      {
        ...sampleLog,
        id: 30,
        group: 'claude',
        other: JSON.stringify({ group_ratio: 1.2 }),
      },
      {
        ...sampleLog,
        id: 31,
        group: 'openai',
        other: JSON.stringify({ group_ratio: 1 }),
      },
    ]

    renderWithProviders(<DesktopFixture logs={groupLogs} />)
    expect(screen.getByText('claude')).toBeVisible()
    expect(screen.getByText('1.2x')).toBeVisible()
    expect(screen.getByText('openai')).toBeVisible()
    expect(screen.getByText('1x')).toBeVisible()
  })

  it('combines stream mode, throughput, first token, and duration in the timing column', () => {
    const streamLog: UsageLog = {
      ...sampleLog,
      id: 40,
      is_stream: true,
      use_time: 5,
      completion_tokens: 740,
      other: JSON.stringify({ frt: 300 }),
    }

    renderWithProviders(<DesktopFixture logs={[streamLog]} />)
    expect(screen.getByText('Stream')).toBeVisible()
    expect(screen.getByText('148 t/s')).toBeVisible()
    expect(screen.getByText('0.3s')).toBeVisible()
    expect(screen.getByText('5.0s')).toBeVisible()
  })
})
