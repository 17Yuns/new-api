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
import { getLobeIcon } from '@/lib/lobe-icon'
import { cn } from '@/lib/utils'

import { formatShare, formatTokens } from '../lib/format'
import type { ModelRanking } from '../types'
import { ModelLink, VendorLink } from './entity-links'
import { GrowthText } from './growth-text'

type ModelLeaderboardProps = {
  rows: ModelRanking[]
  /** Optional map of model_name -> color matching the stacked bar chart above. */
  colorMap?: Record<string, string>
  /** Density variant. `compact` is used inside per-category sections; the
   * default fits the larger overall "Top Models" section. */
  variant?: 'default' | 'compact'
  /** Optional cap (rows beyond this are dropped). */
  limit?: number
}

function getRankBadgeClass(rank: number): string {
  if (rank === 1) {
    return 'bg-amber-500/15 text-amber-700 ring-1 ring-inset ring-amber-500/30 dark:bg-amber-500/20 dark:text-amber-300'
  }
  if (rank === 2) {
    return 'bg-slate-500/12 text-slate-700 ring-1 ring-inset ring-slate-500/25 dark:bg-slate-400/15 dark:text-slate-200'
  }
  if (rank === 3) {
    return 'bg-chart-1/14 text-chart-1 ring-1 ring-inset ring-chart-1/25'
  }
  return 'text-muted-foreground/75'
}

/**
 * Two-column model leaderboard list with podium rank badges, matching chart
 * color indicators, subtle proportional share bars, and growth pills.
 */
export function ModelLeaderboard(props: ModelLeaderboardProps) {
  const limited = props.limit ? props.rows.slice(0, props.limit) : props.rows
  const maxShare = Math.max(...limited.map((row) => row.share), 0.01)
  const half = Math.ceil(limited.length / 2)
  const left = limited.slice(0, half)
  const right = limited.slice(half)
  const variant = props.variant ?? 'default'

  if (limited.length === 0) {
    return null
  }

  return (
    <div className='grid grid-cols-1 gap-x-6 md:grid-cols-2'>
      <ModelList
        rows={left}
        variant={variant}
        colorMap={props.colorMap}
        maxShare={maxShare}
      />
      {right.length > 0 && (
        <ModelList
          rows={right}
          variant={variant}
          colorMap={props.colorMap}
          maxShare={maxShare}
        />
      )}
    </div>
  )
}

function ModelList(props: {
  rows: ModelRanking[]
  variant: 'default' | 'compact'
  colorMap?: Record<string, string>
  maxShare: number
}) {
  const compact = props.variant === 'compact'
  return (
    <ul className='space-y-1'>
      {props.rows.map((row) => {
        const accentColor = props.colorMap?.[row.model_name]
        const barWidthPct = Math.max(
          4,
          Math.min(100, (row.share / props.maxShare) * 100)
        )
        return (
          <li
            key={row.model_name}
            className={cn(
              'hover:bg-muted/40 flex items-center gap-3 rounded-xl px-2.5 transition-colors',
              compact ? 'py-2' : 'py-2.5'
            )}
          >
            <span
              className={cn(
                'flex size-6 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-semibold tabular-nums',
                getRankBadgeClass(row.rank)
              )}
            >
              {row.rank}
            </span>

            <span
              aria-hidden='true'
              className={cn(
                'border-border/70 from-background to-muted/45 dark:from-muted/45 dark:to-muted/20 relative flex shrink-0 items-center justify-center rounded-xl border bg-gradient-to-b shadow-[0_1px_2px_rgba(20,20,19,0.04)] dark:shadow-none',
                compact ? 'size-8' : 'size-9'
              )}
            >
              {getLobeIcon(row.vendor_icon, compact ? 18 : 20)}
              {accentColor && (
                <span
                  className='ring-card absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2'
                  style={{ backgroundColor: accentColor }}
                />
              )}
            </span>

            <div className='min-w-0 flex-1'>
              <div className='flex items-baseline gap-1.5'>
                <ModelLink
                  modelName={row.model_name}
                  className={cn(
                    'text-foreground truncate font-sans font-semibold tracking-[-0.015em]',
                    compact ? 'text-[13px]' : 'text-[14px]'
                  )}
                >
                  {row.model_name}
                </ModelLink>
              </div>
              <div className='text-muted-foreground mt-0.5 flex items-center gap-1.5 text-[11.5px]'>
                <VendorLink
                  vendor={row.vendor}
                  className='truncate font-medium'
                >
                  {row.vendor}
                </VendorLink>
                <span aria-hidden='true' className='opacity-40'>
                  ·
                </span>
                <span className='font-mono tabular-nums'>
                  {formatShare(row.share)}
                </span>
              </div>
              <div className='bg-muted/65 mt-1.5 h-1 w-full overflow-hidden rounded-full'>
                <div
                  className='h-full rounded-full transition-all duration-300'
                  style={{
                    width: `${barWidthPct}%`,
                    backgroundColor: accentColor ?? 'var(--chart-1)',
                  }}
                />
              </div>
            </div>

            <div className='flex shrink-0 flex-col items-end gap-1 text-right'>
              <span
                className={cn(
                  'text-foreground font-mono leading-none font-semibold tabular-nums',
                  compact ? 'text-xs' : 'text-[14px]'
                )}
              >
                {formatTokens(row.total_tokens)}
              </span>
              <GrowthText value={row.growth_pct} pill />
            </div>
          </li>
        )
      })}
    </ul>
  )
}
