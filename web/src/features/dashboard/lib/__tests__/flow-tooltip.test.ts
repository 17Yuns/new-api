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
import { DomTooltipHandler } from '@visactor/vchart'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { FlowQuotaDataItem } from '@/features/dashboard/types'

import { buildDashboardFlowData, buildFlowSankeySpec } from '../flow'

// VChart only enables its DOM tooltip when the environment has a 2D canvas,
// which jsdom lacks. The check runs once, when VChart is imported.
vi.hoisted(() => {
  HTMLCanvasElement.prototype.getContext = (() => ({
    isPointInPath: () => false,
    isPointInStroke: () => false,
  })) as unknown as HTMLCanvasElement['getContext']
})

// Names that users enter must be rendered as text in tooltip titles.
class TitleRenderingTooltipHandler extends DomTooltipHandler {
  renderTitle(value: string): HTMLElement {
    this._component = {
      getSpec: () => ({ className: 'vchart-tooltip-test' }),
    } as unknown as typeof this._component
    this._domStyle = {
      panel: {},
      row: {},
      title: {},
      shape: {},
      key: {},
      value: {},
    }
    this.initRootDom()
    this._updateDomStringByCol({ title: { value }, content: [] })
    return this.getRootDom()
  }
}

const markupName = '<b>token</b>'

const row: FlowQuotaDataItem = {
  user_id: 1,
  username: 'alice',
  node_name: 'node-a',
  token_id: 11,
  token_name: markupName,
  use_group: 'vip',
  channel_id: 101,
  channel_name: 'east',
  model_name: 'gpt-4.1',
  quota: 100,
  token_used: 40,
  count: 2,
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('flow sankey tooltip', () => {
  test('separates model tests, Playground and historical tokenless traffic', () => {
    const entries = ['channel_test', 'playground', undefined].map(
      (token_source) => ({
        ...row,
        token_id: 0,
        token_name: undefined,
        token_source,
      })
    )
    const result = buildDashboardFlowData(
      [...entries, { ...row, token_name: undefined }],
      'quota',
      { role: 'root', deletedTokenLabel: (id) => `deleted-${id}` }
    )
    expect(
      result.flow.nodes
        .filter((node) => node.kind === 'token')
        .map((node) => node.label)
        .sort()
    ).toEqual(['Model test', 'No API token', 'Playground', 'deleted-11'])
  })

  test('renders an HTML token name in the node tooltip title as text', () => {
    const result = buildDashboardFlowData([row], 'quota', { role: 'root' })
    const spec = buildFlowSankeySpec(result.flow, 'Flow')
    const tokenNode = spec.data[0].values[0].nodes.find(
      (node: Record<string, unknown>) => node.key === 'token:11'
    )
    const title = spec.tooltip.mark.title.value(tokenNode)

    const root = new TitleRenderingTooltipHandler().renderTitle(title)

    expect(root.querySelector('b')).toBeNull()
    expect(root.textContent).toContain(markupName)
  })
})
