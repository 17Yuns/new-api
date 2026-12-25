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
import { Layers } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { ModelLogo } from '@/features/dashboard/components/model-logo'
import { getDashboardChartColors } from '@/features/dashboard/lib/charts'
import type { QuotaDataItem } from '@/features/dashboard/types'
import { toIntlLocale } from '@/i18n/languages'
import { formatCompactNumber, formatNumber, formatQuota } from '@/lib/format'
import { cn } from '@/lib/utils'

type BreakdownSortKey = 'quota' | 'count' | 'tokens'

const SORT_OPTIONS: readonly { value: BreakdownSortKey; labelKey: string }[] = [
  { value: 'quota', labelKey: 'Spend' },
  { value: 'count', labelKey: 'Calls' },
  { value: 'tokens', labelKey: 'Tokens' },
]

interface ModelBreakdownCardProps {
  data: QuotaDataItem[]
  loading?: boolean
}

export function ModelBreakdownCard(props: ModelBreakdownCardProps) {
  const { t, i18n } = useTranslation()
  const [sortKey, setSortKey] = useState<BreakdownSortKey>('quota')
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  const { rows, totalMetric } = useMemo(() => {
    const map = new Map<
      string,
      {
        model: string
        quota: number
        count: number
        tokens: number
        cacheRead: number
      }
    >()

    for (const item of props.data) {
      const model = item.model_name || 'Unknown'
      const prev = map.get(model) ?? {
        model,
        quota: 0,
        count: 0,
        tokens: 0,
        cacheRead: 0,
      }
      prev.quota += Number(item.quota) || 0
      prev.count += Number(item.count) || 0
      prev.tokens += Number(item.token_used) || 0
      prev.cacheRead += Number(item.cache_read_tokens) || 0
      map.set(model, prev)
    }

    // Match the exact color assignment domain used by processChartData()
    const sortedDomain = [...map.keys()].sort()
    const palette = getDashboardChartColors(sortedDomain.length + 1)
    const colorByModel = new Map(
      sortedDomain.map((model, idx) => [model, palette[idx] ?? '#D97757'])
    )

    const aggregated = [...map.values()]
      .map((entry) => ({
        ...entry,
        color: colorByModel.get(entry.model) ?? '#D97757',
      }))
      .sort((a, b) => b[sortKey] - a[sortKey])

    const sum = aggregated.reduce((acc, row) => acc + row[sortKey], 0)
    return { rows: aggregated, totalMetric: sum }
  }, [props.data, sortKey])

  let body: React.ReactNode
  if (props.loading) {
    body = (
      <div className='divide-border/60 divide-y'>
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className='space-y-2 px-5 py-3'>
            <div className='flex items-center justify-between gap-2'>
              <Skeleton className='h-4 w-32' />
              <Skeleton className='h-4 w-16' />
            </div>
            <Skeleton className='h-1.5 w-full rounded-full' />
          </div>
        ))}
      </div>
    )
  } else if (rows.length === 0) {
    body = (
      <div className='flex h-[320px] flex-col items-center justify-center gap-1.5 px-4 text-center'>
        <Layers
          className='text-muted-foreground/45 mb-1 size-7 stroke-[1.4]'
          aria-hidden='true'
        />
        <p className='text-foreground/85 text-sm font-medium'>
          {t('No usage data for this period')}
        </p>
        <p className='text-muted-foreground max-w-xs text-xs'>
          {t('Try selecting a wider time range or making an API request.')}
        </p>
      </div>
    )
  } else {
    body = (
      <div className='divide-border/60 max-h-[380px] divide-y overflow-y-auto'>
        {rows.map((row) => {
          const metricVal = row[sortKey]
          const sharePct = totalMetric > 0 ? (metricVal / totalMetric) * 100 : 0
          const cachePct =
            row.tokens > 0
              ? Math.min(100, Math.round((row.cacheRead / row.tokens) * 100))
              : 0

          let primaryDisplay: string
          if (sortKey === 'quota') {
            primaryDisplay = formatQuota(row.quota)
          } else if (sortKey === 'count') {
            primaryDisplay = formatNumber(row.count, locale)
          } else {
            primaryDisplay = formatCompactNumber(row.tokens, locale)
          }

          return (
            <div
              key={row.model}
              className='hover:bg-muted/35 px-5 py-3 transition-colors'
            >
              <div className='flex items-center justify-between gap-3'>
                <div className='flex min-w-0 items-center gap-2.5'>
                  <ModelLogo
                    modelName={row.model}
                    fallbackColor={row.color}
                    framed
                  />
                  <span
                    className='text-foreground truncate font-mono text-[13px] font-medium'
                    title={row.model}
                  >
                    {row.model}
                  </span>
                </div>

                <div className='flex shrink-0 items-baseline gap-2 tabular-nums'>
                  <span className='text-foreground font-mono text-[13px] font-semibold'>
                    {primaryDisplay}
                  </span>
                  <span className='text-muted-foreground w-10 text-right font-mono text-[11px]'>
                    {sharePct.toFixed(1)}%
                  </span>
                </div>
              </div>

              <div className='bg-muted mt-2 h-1.5 w-full overflow-hidden rounded-full'>
                <div
                  className='h-full rounded-full transition-[width] duration-300'
                  style={{
                    width: `${Math.max(sharePct, 1.5)}%`,
                    backgroundColor: row.color,
                  }}
                />
              </div>

              <div className='text-muted-foreground mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tabular-nums'>
                <span>
                  {t('Spend')}:{' '}
                  <span className='text-foreground/80 font-mono'>
                    {formatQuota(row.quota)}
                  </span>
                </span>
                <span>
                  {t('Calls')}:{' '}
                  <span className='text-foreground/80 font-mono'>
                    {formatNumber(row.count, locale)}
                  </span>
                </span>
                <span>
                  {t('Tokens')}:{' '}
                  <span className='text-foreground/80 font-mono'>
                    {formatCompactNumber(row.tokens, locale)}
                  </span>
                </span>
                {cachePct > 0 && (
                  <span>
                    {t('Cache')}:{' '}
                    <span className='text-foreground/80 font-mono'>
                      {cachePct}%
                    </span>
                  </span>
                )}
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div className='bg-card border-border flex flex-col overflow-hidden rounded-xl border'>
      <div className='border-border/70 flex flex-wrap items-center justify-between gap-2.5 border-b px-5 py-3.5'>
        <h3 className='text-foreground text-[14px] font-medium'>
          {t('Model Breakdown')}
        </h3>

        <div className='bg-muted/70 border-border/60 inline-flex h-8 items-center rounded-lg border p-0.5'>
          {SORT_OPTIONS.map((option) => {
            const active = sortKey === option.value
            return (
              <button
                key={option.value}
                type='button'
                onClick={() => setSortKey(option.value)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-xs font-medium transition-all',
                  active
                    ? 'bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {t(option.labelKey)}
              </button>
            )
          })}
        </div>
      </div>

      {body}
    </div>
  )
}
