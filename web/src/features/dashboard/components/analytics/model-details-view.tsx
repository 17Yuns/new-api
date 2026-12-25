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
import { ArrowDown } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { ModelLogo } from '@/features/dashboard/components/model-logo'
import { safeDivide } from '@/features/dashboard/lib'
import { getDashboardChartColors } from '@/features/dashboard/lib/charts'
import type {
  ModelAnalyticsChartTab,
  QuotaDataItem,
} from '@/features/dashboard/types'
import { toIntlLocale } from '@/i18n/languages'
import { formatCompactNumber, formatNumber, formatQuota } from '@/lib/format'
import type { TimeGranularity } from '@/lib/time'
import { cn } from '@/lib/utils'

import { ModelBreakdownCard } from '../models/model-breakdown-card'
import { ModelCharts } from '../models/model-charts'

type TableSortField =
  | 'quota'
  | 'count'
  | 'tokens'
  | 'avgCost'
  | 'avgTokens'
  | 'cacheHit'

interface ModelDetailsViewProps {
  data: QuotaDataItem[]
  loading?: boolean
  timeGranularity: TimeGranularity
  defaultChartTab?: ModelAnalyticsChartTab
}

export function ModelDetailsView(props: ModelDetailsViewProps) {
  const { t, i18n } = useTranslation()
  const [sortField, setSortField] = useState<TableSortField>('quota')
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  const { rows, totalQuota } = useMemo(() => {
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

    const sortedDomain = [...map.keys()].sort()
    const palette = getDashboardChartColors(sortedDomain.length + 1)
    const colorByModel = new Map(
      sortedDomain.map((m, i) => [m, palette[i] ?? '#D97757'])
    )

    let quotaSum = 0
    const computed = [...map.values()].map((entry) => {
      quotaSum += entry.quota
      return {
        ...entry,
        color: colorByModel.get(entry.model) ?? '#D97757',
        avgCost: safeDivide(entry.quota, Math.max(1, entry.count)),
        avgTokens: safeDivide(entry.tokens, Math.max(1, entry.count)),
        cacheHit:
          entry.tokens > 0
            ? Math.min(100, (entry.cacheRead / entry.tokens) * 100)
            : 0,
      }
    })

    computed.sort((a, b) => b[sortField] - a[sortField])
    return { rows: computed, totalQuota: quotaSum }
  }, [props.data, sortField])

  const columns: readonly { field: TableSortField; labelKey: string }[] = [
    { field: 'quota', labelKey: 'Spend' },
    { field: 'count', labelKey: 'Calls' },
    { field: 'tokens', labelKey: 'Tokens' },
    { field: 'avgCost', labelKey: 'Avg / req' },
    { field: 'avgTokens', labelKey: 'Avg tokens / req' },
    { field: 'cacheHit', labelKey: 'Cache Hit Rate' },
  ]

  let tableBody: React.ReactNode
  if (props.loading) {
    tableBody = Array.from({ length: 5 }, (_, idx) => (
      <tr key={idx}>
        <td className='px-5 py-3' colSpan={7}>
          <Skeleton className='h-5 w-full' />
        </td>
      </tr>
    ))
  } else if (rows.length === 0) {
    tableBody = (
      <tr>
        <td
          colSpan={7}
          className='text-muted-foreground px-5 py-10 text-center text-xs'
        >
          {t('No usage data for this period')}
        </td>
      </tr>
    )
  } else {
    tableBody = rows.map((row) => {
      const share = totalQuota > 0 ? (row.quota / totalQuota) * 100 : 0
      return (
        <tr key={row.model} className='hover:bg-muted/35 transition-colors'>
          <td className='px-5 py-3'>
            <div className='flex items-center gap-2.5'>
              <ModelLogo
                modelName={row.model}
                fallbackColor={row.color}
                framed
              />
              <span className='text-foreground font-mono font-medium'>
                {row.model}
              </span>
              <span className='text-muted-foreground inline-flex items-center gap-1 font-mono text-[11px] tabular-nums'>
                <span
                  className='size-1.5 shrink-0 rounded-full'
                  style={{ backgroundColor: row.color }}
                  aria-hidden='true'
                />
                {share.toFixed(1)}%
              </span>
            </div>
          </td>
          <td className='text-foreground px-4 py-3 text-right font-mono font-semibold tabular-nums'>
            {formatQuota(row.quota)}
          </td>
          <td className='text-foreground/85 px-4 py-3 text-right font-mono tabular-nums'>
            {formatNumber(row.count, locale)}
          </td>
          <td className='text-foreground/85 px-4 py-3 text-right font-mono tabular-nums'>
            {formatCompactNumber(row.tokens, locale)}
          </td>
          <td className='text-muted-foreground px-4 py-3 text-right font-mono tabular-nums'>
            {formatQuota(Math.round(row.avgCost))}
          </td>
          <td className='text-muted-foreground px-4 py-3 text-right font-mono tabular-nums'>
            {formatCompactNumber(Math.round(row.avgTokens), locale)}
          </td>
          <td className='text-foreground/85 px-4 py-3 text-right font-mono tabular-nums'>
            {row.cacheHit.toFixed(1)}%
          </td>
        </tr>
      )
    })
  }

  return (
    <div className='space-y-4'>
      <div className='grid gap-4 xl:grid-cols-12'>
        <div className='xl:col-span-7'>
          <ModelCharts
            data={props.data}
            loading={props.loading}
            defaultChartTab={props.defaultChartTab}
            timeGranularity={props.timeGranularity}
          />
        </div>
        <div className='xl:col-span-5'>
          <ModelBreakdownCard data={props.data} loading={props.loading} />
        </div>
      </div>

      {/* Full-width sortable model efficiency table */}
      <div className='bg-card border-border overflow-hidden rounded-xl border'>
        <div className='border-border/70 flex items-center justify-between border-b px-5 py-3.5'>
          <h3 className='text-foreground text-[14px] font-medium'>
            {t('Model Breakdown')}
          </h3>
          <span className='text-muted-foreground text-xs tabular-nums'>
            {rows.length} {t('Models')}
          </span>
        </div>

        <div className='overflow-x-auto'>
          <table className='w-full border-collapse text-left text-[13px]'>
            <thead>
              <tr className='border-border/70 text-muted-foreground border-b text-xs'>
                <th className='px-5 py-3 font-medium'>{t('Model')}</th>
                {columns.map((col) => {
                  const active = sortField === col.field
                  return (
                    <th
                      key={col.field}
                      className='px-4 py-3 text-right font-medium'
                    >
                      <button
                        type='button'
                        onClick={() => setSortField(col.field)}
                        className={cn(
                          'inline-flex items-center gap-1 transition-colors',
                          active
                            ? 'text-foreground font-semibold'
                            : 'hover:text-foreground'
                        )}
                      >
                        <span>{t(col.labelKey)}</span>
                        {active && (
                          <ArrowDown className='size-3' aria-hidden='true' />
                        )}
                      </button>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody className='divide-border/60 divide-y'>{tableBody}</tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
