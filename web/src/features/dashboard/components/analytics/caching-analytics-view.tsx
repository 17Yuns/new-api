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
import { VChart } from '@visactor/react-vchart'
import { Database, Download, Layers, Upload } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { ModelLogo } from '@/features/dashboard/components/model-logo'
import { useVChartThemeReady } from '@/features/dashboard/hooks/use-vchart-theme'
import { calculateDashboardStats } from '@/features/dashboard/lib'
import type { QuotaDataItem } from '@/features/dashboard/types'
import { toIntlLocale } from '@/i18n/languages'
import { formatCompactNumber, formatNumber } from '@/lib/format'
import { formatChartTime, type TimeGranularity } from '@/lib/time'
import { VCHART_OPTION } from '@/lib/vchart'

interface CachingAnalyticsViewProps {
  data: QuotaDataItem[]
  loading?: boolean
  timeGranularity: TimeGranularity
}

export function CachingAnalyticsView(props: CachingAnalyticsViewProps) {
  const { t, i18n } = useTranslation()
  const { themeReady, chartTheme } = useVChartThemeReady()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  const stats = useMemo(() => calculateDashboardStats(props.data), [props.data])
  const totalTokens = stats.totalTokens
  const cacheRead = stats.totalCacheReadTokens
  const cacheWrite = stats.totalCacheCreationTokens
  const uncachedTokens = Math.max(0, totalTokens - cacheRead - cacheWrite)
  const compositionTotal = Math.max(1, cacheRead + cacheWrite + uncachedTokens)

  const hitPct =
    totalTokens > 0 ? Math.min(100, (cacheRead / totalTokens) * 100) : 0
  const readSharePct = (cacheRead / compositionTotal) * 100
  const writeSharePct = (cacheWrite / compositionTotal) * 100
  const uncachedSharePct = Math.max(0, 100 - readSharePct - writeSharePct)

  const { trendSpec, modelCacheRows } = useMemo(() => {
    const timeTimestamps = new Map<string, number>()
    const bucketMap = new Map<string, { read: number; write: number }>()
    const modelMap = new Map<
      string,
      { model: string; tokens: number; read: number; write: number }
    >()

    for (const item of props.data) {
      const ts = Number(item.created_at) || 0
      const timeKey = formatChartTime(ts, props.timeGranularity)
      timeTimestamps.set(
        timeKey,
        Math.min(timeTimestamps.get(timeKey) ?? ts, ts)
      )

      const read = Number(item.cache_read_tokens) || 0
      const write = Number(item.cache_creation_tokens) || 0
      const tok = Number(item.token_used) || 0
      const prevBucket = bucketMap.get(timeKey) ?? { read: 0, write: 0 }
      prevBucket.read += read
      prevBucket.write += write
      bucketMap.set(timeKey, prevBucket)

      const model = item.model_name || 'Unknown'
      const prevModel = modelMap.get(model) ?? {
        model,
        tokens: 0,
        read: 0,
        write: 0,
      }
      prevModel.tokens += tok
      prevModel.read += read
      prevModel.write += write
      modelMap.set(model, prevModel)
    }

    const sortedTimes = [...timeTimestamps.entries()]
      .sort((a, b) => a[1] - b[1])
      .map(([time]) => time)

    const readLabel = t('Cache Read')
    const writeLabel = t('Cache Write')
    const values: Array<{ Time: string; Type: string; Tokens: number }> = []
    for (const time of sortedTimes) {
      const entry = bucketMap.get(time)
      values.push({ Time: time, Type: readLabel, Tokens: entry?.read ?? 0 })
      values.push({ Time: time, Type: writeLabel, Tokens: entry?.write ?? 0 })
    }

    const spec = {
      type: 'area',
      data: [{ id: 'cacheTrend', values }],
      xField: 'Time',
      yField: 'Tokens',
      seriesField: 'Type',
      stack: false,
      padding: { top: 12, right: 12, bottom: 4, left: 6 },
      color: {
        type: 'ordinal',
        domain: [readLabel, writeLabel],
        range: ['#D97757', '#D9A35B'],
      },
      axes: [
        {
          orient: 'bottom' as const,
          domainLine: { visible: false },
          tick: { visible: false },
          grid: { visible: false },
          label: { style: { fontSize: 11 } },
        },
        {
          orient: 'left' as const,
          domainLine: { visible: false },
          tick: { visible: false },
          grid: {
            visible: true,
            style: { lineDash: [3, 3], lineWidth: 1, strokeOpacity: 0.45 },
          },
          label: { style: { fontSize: 11 } },
        },
      ],
      legends: {
        visible: true,
        orient: 'bottom' as const,
        position: 'start' as const,
        padding: { top: 12 },
        item: {
          shape: { style: { symbolType: 'circle', size: 8 } },
          label: { style: { fontSize: 12 } },
        },
      },
      area: { style: { fillOpacity: 0.14, curveType: 'monotone' } },
      line: { style: { lineWidth: 2, curveType: 'monotone' } },
      point: { visible: false },
      crosshair: {
        xField: {
          visible: true,
          line: { style: { lineDash: [3, 3], lineWidth: 1 } },
        },
      },
      tooltip: {
        mark: {
          content: [
            {
              key: (datum: Record<string, unknown>) =>
                String(datum?.Type ?? ''),
              value: (datum: Record<string, unknown>) =>
                formatCompactNumber(Number(datum?.Tokens) || 0, locale),
            },
          ],
        },
      },
      background: { fill: 'transparent' },
      animation: true,
    }

    const ranked = [...modelMap.values()]
      .map((entry) => ({
        ...entry,
        hitRate:
          entry.tokens > 0
            ? Math.min(100, (entry.read / entry.tokens) * 100)
            : 0,
      }))
      .sort((a, b) => b.hitRate - a.hitRate)

    return { trendSpec: spec, modelCacheRows: ranked }
  }, [props.data, props.timeGranularity, locale, t])

  const kpis = [
    {
      key: 'hit-rate',
      title: t('Cache Hit Rate'),
      icon: Database,
      value: `${hitPct.toFixed(1)}%`,
      sub: t('Prompt Caching'),
    },
    {
      key: 'cache-read',
      title: t('Cache Read'),
      icon: Download,
      value: formatCompactNumber(cacheRead, locale),
      sub: formatNumber(cacheRead, locale),
    },
    {
      key: 'cache-write',
      title: t('Cache Write'),
      icon: Upload,
      value: formatCompactNumber(cacheWrite, locale),
      sub: formatNumber(cacheWrite, locale),
    },
    {
      key: 'uncached',
      title: t('Uncached Tokens'),
      icon: Layers,
      value: formatCompactNumber(uncachedTokens, locale),
      sub: formatNumber(uncachedTokens, locale),
    },
  ]

  const isEmpty = !props.loading && props.data.length === 0

  let cacheTrendBody: React.ReactNode = null
  if (props.loading) {
    cacheTrendBody = <Skeleton className='h-full w-full rounded-lg' />
  } else if (isEmpty) {
    cacheTrendBody = (
      <div className='text-muted-foreground flex h-full items-center justify-center text-xs'>
        {t('No usage data for this period')}
      </div>
    )
  } else if (themeReady) {
    cacheTrendBody = (
      <VChart
        key={`cache-trend-${props.data.length}-${chartTheme}`}
        spec={{
          ...trendSpec,
          theme: chartTheme,
          background: 'transparent',
        }}
        option={VCHART_OPTION}
      />
    )
  }

  let modelCacheBody: React.ReactNode
  if (props.loading) {
    modelCacheBody = (
      <div className='divide-border/60 divide-y'>
        {Array.from({ length: 6 }, (_, idx) => (
          <div key={idx} className='space-y-2 px-5 py-3'>
            <Skeleton className='h-4 w-36' />
            <Skeleton className='h-1.5 w-full rounded-full' />
          </div>
        ))}
      </div>
    )
  } else if (modelCacheRows.length === 0) {
    modelCacheBody = (
      <div className='text-muted-foreground py-16 text-center text-xs'>
        {t('No usage data for this period')}
      </div>
    )
  } else {
    modelCacheBody = (
      <div className='divide-border/60 max-h-[360px] divide-y overflow-y-auto'>
        {modelCacheRows.map((row) => (
          <div key={row.model} className='px-5 py-3'>
            <div className='flex items-center justify-between gap-2'>
              <div className='flex min-w-0 items-center gap-2.5'>
                <ModelLogo modelName={row.model} framed />
                <span className='text-foreground truncate font-mono text-[13px] font-medium'>
                  {row.model}
                </span>
              </div>
              <span className='text-foreground shrink-0 font-mono text-[13px] font-semibold tabular-nums'>
                {row.hitRate.toFixed(1)}%
              </span>
            </div>
            <div className='bg-muted mt-2 h-1.5 w-full overflow-hidden rounded-full'>
              <div
                className='bg-chart-1 h-full rounded-full'
                style={{ width: `${Math.max(row.hitRate, 1.5)}%` }}
              />
            </div>
            <div className='text-muted-foreground mt-1.5 flex items-center gap-3 text-[11px] tabular-nums'>
              <span>
                {t('Cache Read')}:{' '}
                <span className='text-foreground/80 font-mono'>
                  {formatCompactNumber(row.read, locale)}
                </span>
              </span>
              <span>
                {t('Cache Write')}:{' '}
                <span className='text-foreground/80 font-mono'>
                  {formatCompactNumber(row.write, locale)}
                </span>
              </span>
            </div>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className='space-y-4'>
      <div className='grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4'>
        {kpis.map((card) => {
          const Icon = card.icon
          return (
            <div
              key={card.key}
              className='bg-card border-border flex min-w-0 flex-col justify-between rounded-xl border px-5 py-4'
            >
              <div className='flex items-center justify-between gap-2'>
                <span className='text-muted-foreground truncate text-[13px] font-medium'>
                  {card.title}
                </span>
                <Icon
                  className='text-muted-foreground/65 size-4 shrink-0 stroke-[1.6]'
                  aria-hidden='true'
                />
              </div>
              {props.loading ? (
                <div className='mt-2.5 space-y-2'>
                  <Skeleton className='h-7 w-24' />
                  <Skeleton className='h-3.5 w-28' />
                </div>
              ) : (
                <>
                  <div className='text-foreground mt-2 truncate font-mono text-[24px] leading-tight font-semibold tracking-[-0.02em] tabular-nums'>
                    {card.value}
                  </div>
                  <div className='text-muted-foreground mt-2 truncate font-mono text-xs tabular-nums'>
                    {card.sub}
                  </div>
                </>
              )}
            </div>
          )
        })}
      </div>

      {/* Token composition bar */}
      <div className='bg-card border-border rounded-xl border px-5 py-4'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <h3 className='text-foreground text-[14px] font-medium'>
            {t('Token Composition')}
          </h3>
          <span className='text-muted-foreground font-mono text-xs tabular-nums'>
            {t('Total:')} {formatCompactNumber(totalTokens, locale)}
          </span>
        </div>

        {props.loading ? (
          <Skeleton className='mt-3 h-3 w-full rounded-full' />
        ) : (
          <>
            <div className='bg-muted mt-3 flex h-3 w-full overflow-hidden rounded-full'>
              <div
                style={{
                  width: `${readSharePct}%`,
                  backgroundColor: '#D97757',
                }}
                className='h-full transition-[width] duration-300'
              />
              <div
                style={{
                  width: `${writeSharePct}%`,
                  backgroundColor: '#D9A35B',
                }}
                className='h-full transition-[width] duration-300'
              />
              <div
                style={{
                  width: `${uncachedSharePct}%`,
                  backgroundColor: '#C5C2B8',
                }}
                className='h-full transition-[width] duration-300'
              />
            </div>

            <div className='mt-3 flex flex-wrap items-center gap-x-6 gap-y-1.5 text-xs tabular-nums'>
              <span className='inline-flex items-center gap-2'>
                <span
                  className='size-2.5 rounded-full'
                  style={{ backgroundColor: '#D97757' }}
                />
                <span className='text-muted-foreground'>{t('Cache Read')}</span>
                <span className='text-foreground font-mono font-medium'>
                  {readSharePct.toFixed(1)}%
                </span>
              </span>
              <span className='inline-flex items-center gap-2'>
                <span
                  className='size-2.5 rounded-full'
                  style={{ backgroundColor: '#D9A35B' }}
                />
                <span className='text-muted-foreground'>
                  {t('Cache Write')}
                </span>
                <span className='text-foreground font-mono font-medium'>
                  {writeSharePct.toFixed(1)}%
                </span>
              </span>
              <span className='inline-flex items-center gap-2'>
                <span
                  className='size-2.5 rounded-full'
                  style={{ backgroundColor: '#C5C2B8' }}
                />
                <span className='text-muted-foreground'>
                  {t('Uncached Tokens')}
                </span>
                <span className='text-foreground font-mono font-medium'>
                  {uncachedSharePct.toFixed(1)}%
                </span>
              </span>
            </div>
          </>
        )}
      </div>

      {/* Cache trend + Per-model cache efficiency */}
      <div className='grid gap-4 xl:grid-cols-12'>
        <div className='bg-card border-border overflow-hidden rounded-xl border xl:col-span-7'>
          <div className='border-border/70 border-b px-5 py-3.5'>
            <h3 className='text-foreground text-[14px] font-medium'>
              {t('Cache Trend')}
            </h3>
          </div>
          <div className='h-[320px] px-3 pt-2 pb-3 sm:h-[360px] sm:px-4 sm:pb-4'>
            {cacheTrendBody}
          </div>
        </div>

        <div className='bg-card border-border overflow-hidden rounded-xl border xl:col-span-5'>
          <div className='border-border/70 border-b px-5 py-3.5'>
            <h3 className='text-foreground text-[14px] font-medium'>
              {t('Cache Efficiency by Model')}
            </h3>
          </div>
          {modelCacheBody}
        </div>
      </div>
    </div>
  )
}
