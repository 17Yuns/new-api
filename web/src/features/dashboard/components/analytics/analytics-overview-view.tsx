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
import { Link } from '@tanstack/react-router'
import { VChart } from '@visactor/react-vchart'
import {
  AreaChart,
  ArrowRight,
  BarChart3,
  Coins,
  Database,
  Hash,
  KeyRound,
  Layers,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { ModelLogo } from '@/features/dashboard/components/model-logo'
import { useVChartThemeReady } from '@/features/dashboard/hooks/use-vchart-theme'
import { calculateDashboardStats, safeDivide } from '@/features/dashboard/lib'
import { getDashboardChartColors } from '@/features/dashboard/lib/charts'
import type {
  FlowQuotaDataItem,
  QuotaDataItem,
} from '@/features/dashboard/types'
import { toIntlLocale } from '@/i18n/languages'
import { getCurrencyDisplay } from '@/lib/currency'
import { formatCompactNumber, formatNumber, formatQuota } from '@/lib/format'
import { formatChartTime, type TimeGranularity } from '@/lib/time'
import { cn } from '@/lib/utils'
import { VCHART_OPTION } from '@/lib/vchart'

type TrendMetric = 'quota' | 'count' | 'tokens' | 'cache'
type TrendVisual = 'bar' | 'area'
type TrendGrouping = 'model' | 'total'

const METRIC_OPTIONS: readonly { value: TrendMetric; labelKey: string }[] = [
  { value: 'quota', labelKey: 'Spend' },
  { value: 'count', labelKey: 'Calls' },
  { value: 'tokens', labelKey: 'Tokens' },
  { value: 'cache', labelKey: 'Cache Read' },
]

interface AnalyticsOverviewViewProps {
  data: QuotaDataItem[]
  previousData: QuotaDataItem[]
  flowData: FlowQuotaDataItem[]
  loading?: boolean
  flowLoading?: boolean
  timeGranularity: TimeGranularity
  rangeDays: number
}

function formatDeltaPct(current: number, previous: number): string | null {
  if (previous <= 0) return null
  const pct = ((current - previous) / previous) * 100
  if (!Number.isFinite(pct)) return null
  const sign = pct > 0 ? '+' : ''
  return `${sign}${pct.toFixed(1)}%`
}

function DeltaBadge(props: {
  current: number
  previous: number
  higherIsBetter?: boolean
}) {
  const { t } = useTranslation()
  const label = formatDeltaPct(props.current, props.previous)
  if (!label) return null
  const isUp = props.current >= props.previous
  const isFavorable = props.higherIsBetter ? isUp : !isUp
  return (
    <span
      title={t('vs prev period')}
      className={cn(
        'inline-flex items-center rounded-md px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums',
        isFavorable
          ? 'bg-success/12 text-success'
          : 'bg-chart-1/12 text-chart-1'
      )}
    >
      {label}
    </span>
  )
}

export function AnalyticsOverviewView(props: AnalyticsOverviewViewProps) {
  const { t, i18n } = useTranslation()
  const { themeReady, chartTheme } = useVChartThemeReady()
  const [metric, setMetric] = useState<TrendMetric>('quota')
  const [visual, setVisual] = useState<TrendVisual>('bar')
  const [grouping, setGrouping] = useState<TrendGrouping>('model')
  const language = i18n.resolvedLanguage || i18n.language
  const locale = toIntlLocale(language)
  const { config: currencyConfig } = getCurrencyDisplay()
  const quotaPerUnit = currencyConfig.quotaPerUnit || 500000

  const currentStats = useMemo(
    () => calculateDashboardStats(props.data),
    [props.data]
  )
  const prevStats = useMemo(
    () => calculateDashboardStats(props.previousData),
    [props.previousData]
  )

  const totalQuota = currentStats.totalQuota
  const totalCount = currentStats.totalCount
  const totalTokens = currentStats.totalTokens
  const cacheRead = currentStats.totalCacheReadTokens
  const cacheWrite = currentStats.totalCacheCreationTokens
  const cacheHitPct =
    totalTokens > 0 ? Math.min(100, (cacheRead / totalTokens) * 100) : 0
  const prevCacheHitPct =
    prevStats.totalTokens > 0
      ? Math.min(
          100,
          (prevStats.totalCacheReadTokens / prevStats.totalTokens) * 100
        )
      : 0

  const dailyAvgQuota = safeDivide(totalQuota, Math.max(1, props.rangeDays))
  const avgQuotaPerReq = safeDivide(totalQuota, Math.max(1, totalCount))
  const avgTokensPerReq = safeDivide(totalTokens, Math.max(1, totalCount))
  const rangeMinutes = Math.max(1, props.rangeDays * 1440)
  const avgRpm = safeDivide(totalCount, rangeMinutes)
  const avgTpm = safeDivide(totalTokens, rangeMinutes)
  const avgRpmDisplay =
    avgRpm >= 10 ? formatNumber(Math.round(avgRpm), locale) : avgRpm.toFixed(2)

  const { chartSpec, topModels } = useMemo(() => {
    const timeTimestamps = new Map<string, number>()
    const bucketModelMap = new Map<string, Map<string, number>>()
    const modelSummaryMap = new Map<
      string,
      {
        model: string
        quota: number
        count: number
        tokens: number
        cacheRead: number
      }
    >()

    const extractMetricValue = (item: QuotaDataItem): number => {
      switch (metric) {
        case 'quota':
          return Number(((Number(item.quota) || 0) / quotaPerUnit).toFixed(4))
        case 'count':
          return Number(item.count) || 0
        case 'tokens':
          return Number(item.token_used) || 0
        case 'cache':
          return Number(item.cache_read_tokens) || 0
      }
    }

    for (const item of props.data) {
      const ts = Number(item.created_at) || 0
      const timeKey = formatChartTime(ts, props.timeGranularity)
      timeTimestamps.set(
        timeKey,
        Math.min(timeTimestamps.get(timeKey) ?? ts, ts)
      )

      const model = item.model_name || 'Unknown'
      const val = extractMetricValue(item)
      const seriesKey = grouping === 'total' ? t('Total') : model
      let seriesMap = bucketModelMap.get(timeKey)
      if (!seriesMap) {
        seriesMap = new Map()
        bucketModelMap.set(timeKey, seriesMap)
      }
      seriesMap.set(seriesKey, (seriesMap.get(seriesKey) ?? 0) + val)

      const prev = modelSummaryMap.get(model) ?? {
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
      modelSummaryMap.set(model, prev)
    }

    const sortedTimes = [...timeTimestamps.entries()]
      .sort((a, b) => a[1] - b[1])
      .map(([time]) => time)

    const sortedModels = [...modelSummaryMap.keys()].sort()
    const palette = getDashboardChartColors(sortedModels.length + 1)
    const colorByModel = new Map(
      sortedModels.map((m, idx) => [m, palette[idx] ?? '#D97757'])
    )

    const rankedModels = [...modelSummaryMap.values()]
      .map((entry) => ({
        ...entry,
        color: colorByModel.get(entry.model) ?? '#D97757',
      }))
      .sort((a, b) => b.quota - a.quota)

    const seriesDomain = grouping === 'total' ? [t('Total')] : sortedModels
    const seriesColors =
      grouping === 'total'
        ? ['#D97757']
        : seriesDomain.map((m) => colorByModel.get(m) ?? '#D97757')

    const values: Array<{ Time: string; Series: string; Value: number }> = []
    for (const time of sortedTimes) {
      const seriesMap = bucketModelMap.get(time)
      for (const s of seriesDomain) {
        values.push({
          Time: time,
          Series: s,
          Value: Number((seriesMap?.get(s) ?? 0).toFixed(4)),
        })
      }
    }

    const tooltipLocale = toIntlLocale(language)
    const formatTooltipVal = (raw: number) => {
      if (metric === 'quota') {
        return formatQuota(Math.round(raw * quotaPerUnit))
      }
      if (metric === 'tokens' || metric === 'cache') {
        return formatCompactNumber(raw, tooltipLocale)
      }
      return formatNumber(Math.round(raw), tooltipLocale)
    }

    const axes = [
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
    ]

    const baseSpec = {
      type: visual === 'bar' ? 'bar' : 'area',
      data: [{ id: 'overviewTrend', values }],
      xField: 'Time',
      yField: 'Value',
      seriesField: 'Series',
      stack: visual === 'bar' || grouping === 'model',
      padding: { top: 12, right: 12, bottom: 4, left: 6 },
      axes,
      color: {
        type: 'ordinal',
        domain: seriesDomain,
        range: seriesColors,
      },
      legends: {
        visible: grouping === 'model' && seriesDomain.length > 1,
        orient: 'bottom' as const,
        position: 'start' as const,
        selectMode: 'single' as const,
        padding: { top: 12 },
        item: {
          shape: { style: { symbolType: 'circle', size: 8 } },
          label: { style: { fontSize: 12 } },
        },
      },
      tooltip: {
        mark: {
          content: [
            {
              key: (datum: Record<string, unknown>) =>
                String(datum?.Series ?? ''),
              value: (datum: Record<string, unknown>) =>
                formatTooltipVal(Number(datum?.Value) || 0),
            },
          ],
        },
      },
      background: { fill: 'transparent' },
      animation: true,
      ...(visual === 'bar'
        ? {
            barMaxWidth: 28,
            bar: {
              style: { cornerRadius: 2 },
              state: { hover: { fillOpacity: 0.85 } },
            },
          }
        : {
            area: { style: { fillOpacity: 0.14, curveType: 'monotone' } },
            line: { style: { lineWidth: 2, curveType: 'monotone' } },
            point: { visible: false },
            crosshair: {
              xField: {
                visible: true,
                line: { style: { lineDash: [3, 3], lineWidth: 1 } },
              },
            },
          }),
    }

    return { chartSpec: baseSpec, topModels: rankedModels }
  }, [
    props.data,
    props.timeGranularity,
    metric,
    visual,
    grouping,
    quotaPerUnit,
    language,
    t,
  ])

  const topKeys = useMemo(() => {
    const keyMap = new Map<
      string,
      {
        id: string
        name: string
        group: string
        quota: number
        count: number
        tokens: number
      }
    >()

    for (const row of props.flowData) {
      const id = String(row.token_id ?? row.token_name ?? 'unknown')
      const name =
        row.token_name || (row.token_id ? `#${row.token_id}` : t('Unknown'))
      const prev = keyMap.get(id) ?? {
        id,
        name,
        group: row.use_group || 'default',
        quota: 0,
        count: 0,
        tokens: 0,
      }
      prev.quota += Number(row.quota) || 0
      prev.count += Number(row.count) || 0
      prev.tokens += Number(row.token_used) || 0
      keyMap.set(id, prev)
    }

    const palette = getDashboardChartColors(keyMap.size + 1)
    return [...keyMap.values()]
      .sort((a, b) => b.quota - a.quota)
      .map((entry, idx) => ({
        ...entry,
        color: palette[idx % palette.length],
      }))
  }, [props.flowData, t])

  const totalKeyQuota = useMemo(
    () => topKeys.reduce((acc, k) => acc + k.quota, 0),
    [topKeys]
  )

  const isEmpty = !props.loading && props.data.length === 0

  let heroChartBody: React.ReactNode = null
  if (props.loading) {
    heroChartBody = <Skeleton className='h-full w-full rounded-lg' />
  } else if (isEmpty) {
    heroChartBody = (
      <div className='flex h-full flex-col items-center justify-center gap-1.5 px-4 text-center'>
        <BarChart3
          className='text-muted-foreground/45 mb-1 size-7 stroke-[1.4]'
          aria-hidden='true'
        />
        <p className='text-foreground/85 text-sm font-medium'>
          {t('No usage data for this period')}
        </p>
        <p className='text-muted-foreground max-w-sm text-xs'>
          {t('Try selecting a wider time range or making an API request.')}
        </p>
      </div>
    )
  } else if (themeReady) {
    heroChartBody = (
      <VChart
        key={`${metric}-${visual}-${grouping}-${props.data.length}-${chartTheme}`}
        spec={{
          ...chartSpec,
          theme: chartTheme,
          background: 'transparent',
        }}
        option={VCHART_OPTION}
      />
    )
  }

  const kpiCards = [
    {
      key: 'quota',
      title: t('Total Quota'),
      icon: Coins,
      value: formatQuota(totalQuota),
      delta: (
        <DeltaBadge current={totalQuota} previous={prevStats.totalQuota} />
      ),
      footer: (
        <span className='text-muted-foreground text-xs tabular-nums'>
          {t('Daily avg')}{' '}
          <strong className='text-foreground/85 font-mono font-medium'>
            {formatQuota(Math.round(dailyAvgQuota))}
          </strong>
        </span>
      ),
    },
    {
      key: 'count',
      title: t('Total Count'),
      icon: Hash,
      value: formatNumber(totalCount, locale),
      delta: (
        <DeltaBadge current={totalCount} previous={prevStats.totalCount} />
      ),
      footer: (
        <span className='text-muted-foreground flex flex-wrap items-center gap-x-2 text-xs tabular-nums'>
          <span>
            {t('Average RPM')}{' '}
            <strong className='text-foreground/85 font-mono font-medium'>
              {avgRpmDisplay}
            </strong>
          </span>
          <span className='text-border'>·</span>
          <span>
            {t('Avg / req')}{' '}
            <strong className='text-foreground/85 font-mono font-medium'>
              {formatQuota(Math.round(avgQuotaPerReq))}
            </strong>
          </span>
        </span>
      ),
    },
    {
      key: 'tokens',
      title: t('Total Tokens'),
      icon: Layers,
      value: formatCompactNumber(totalTokens, locale),
      delta: (
        <DeltaBadge current={totalTokens} previous={prevStats.totalTokens} />
      ),
      footer: (
        <span className='text-muted-foreground flex flex-wrap items-center gap-x-2 text-xs tabular-nums'>
          <span>
            {t('Average TPM')}{' '}
            <strong className='text-foreground/85 font-mono font-medium'>
              {formatCompactNumber(Math.round(avgTpm), locale)}
            </strong>
          </span>
          <span className='text-border'>·</span>
          <span>
            {t('Avg tokens / req')}{' '}
            <strong className='text-foreground/85 font-mono font-medium'>
              {formatCompactNumber(Math.round(avgTokensPerReq), locale)}
            </strong>
          </span>
        </span>
      ),
    },
    {
      key: 'cache',
      title: t('Prompt Caching'),
      icon: Database,
      value: `${cacheHitPct.toFixed(1)}%`,
      delta: (
        <DeltaBadge
          current={cacheHitPct}
          previous={prevCacheHitPct}
          higherIsBetter
        />
      ),
      footer: (
        <span className='text-muted-foreground flex flex-wrap items-center gap-x-2 text-xs tabular-nums'>
          <span>
            {t('Cache Read')}{' '}
            <strong className='text-foreground/85 font-mono font-medium'>
              {formatCompactNumber(cacheRead, locale)}
            </strong>
          </span>
          <span className='text-border'>·</span>
          <span>
            {t('Cache Write')}{' '}
            <strong className='text-foreground/85 font-mono font-medium'>
              {formatCompactNumber(cacheWrite, locale)}
            </strong>
          </span>
        </span>
      ),
    },
  ]

  let topModelsBody: React.ReactNode
  if (props.loading) {
    topModelsBody = (
      <div className='divide-border/60 divide-y'>
        {Array.from({ length: 5 }, (_, idx) => (
          <div key={idx} className='space-y-2 px-5 py-3'>
            <Skeleton className='h-4 w-40' />
            <Skeleton className='h-1.5 w-full rounded-full' />
          </div>
        ))}
      </div>
    )
  } else if (topModels.length === 0) {
    topModelsBody = (
      <div className='text-muted-foreground py-12 text-center text-xs'>
        {t('No usage data for this period')}
      </div>
    )
  } else {
    topModelsBody = (
      <div className='divide-border/60 divide-y'>
        {topModels.slice(0, 6).map((row) => {
          const share = totalQuota > 0 ? (row.quota / totalQuota) * 100 : 0
          return (
            <div key={row.model} className='px-5 py-3'>
              <div className='flex items-center justify-between gap-3'>
                <div className='flex min-w-0 items-center gap-2.5'>
                  <ModelLogo
                    modelName={row.model}
                    fallbackColor={row.color}
                    framed
                  />
                  <span className='text-foreground truncate font-mono text-[13px] font-medium'>
                    {row.model}
                  </span>
                </div>
                <div className='flex shrink-0 items-baseline gap-2.5 tabular-nums'>
                  <span className='text-muted-foreground text-xs'>
                    {formatNumber(row.count, locale)} {t('Calls')}
                  </span>
                  <span className='text-foreground font-mono text-[13px] font-semibold'>
                    {formatQuota(row.quota)}
                  </span>
                </div>
              </div>
              <div className='bg-muted mt-2 h-1.5 w-full overflow-hidden rounded-full'>
                <div
                  className='h-full rounded-full'
                  style={{
                    width: `${Math.max(share, 1.5)}%`,
                    backgroundColor: row.color,
                  }}
                />
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  let topKeysBody: React.ReactNode
  if (props.flowLoading) {
    topKeysBody = (
      <div className='divide-border/60 divide-y'>
        {Array.from({ length: 5 }, (_, idx) => (
          <div key={idx} className='space-y-2 px-5 py-3'>
            <Skeleton className='h-4 w-40' />
            <Skeleton className='h-1.5 w-full rounded-full' />
          </div>
        ))}
      </div>
    )
  } else if (topKeys.length === 0) {
    topKeysBody = (
      <div className='flex flex-col items-center justify-center gap-1 py-12 text-center'>
        <KeyRound
          className='text-muted-foreground/45 size-6 stroke-[1.5]'
          aria-hidden='true'
        />
        <span className='text-muted-foreground text-xs'>
          {t('No usage data for this period')}
        </span>
      </div>
    )
  } else {
    topKeysBody = (
      <div className='divide-border/60 divide-y'>
        {topKeys.slice(0, 6).map((row) => {
          const share =
            totalKeyQuota > 0 ? (row.quota / totalKeyQuota) * 100 : 0
          return (
            <div key={row.id} className='px-5 py-3'>
              <div className='flex items-center justify-between gap-3'>
                <div className='flex min-w-0 items-center gap-2'>
                  <span
                    className='size-2.5 shrink-0 rounded-full'
                    style={{ backgroundColor: row.color }}
                    aria-hidden='true'
                  />
                  <span className='text-foreground truncate text-[13px] font-medium'>
                    {row.name}
                  </span>
                  <span className='bg-muted text-muted-foreground shrink-0 rounded px-1.5 py-0.5 font-mono text-[10.5px]'>
                    {row.group}
                  </span>
                </div>
                <div className='flex shrink-0 items-baseline gap-2.5 tabular-nums'>
                  <span className='text-muted-foreground text-xs'>
                    {formatNumber(row.count, locale)} {t('Calls')}
                  </span>
                  <span className='text-foreground font-mono text-[13px] font-semibold'>
                    {formatQuota(row.quota)}
                  </span>
                </div>
              </div>
              <div className='bg-muted mt-2 h-1.5 w-full overflow-hidden rounded-full'>
                <div
                  className='h-full rounded-full'
                  style={{
                    width: `${Math.max(share, 1.5)}%`,
                    backgroundColor: row.color,
                  }}
                />
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div className='space-y-4'>
      {/* 1. Executive KPI row with period-over-period delta */}
      <div className='grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4'>
        {kpiCards.map((card) => {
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
                  <Skeleton className='h-3.5 w-32' />
                </div>
              ) : (
                <>
                  <div className='mt-2 flex flex-wrap items-baseline gap-2'>
                    <span className='text-foreground font-mono text-[24px] leading-tight font-semibold tracking-[-0.02em] tabular-nums sm:text-[26px]'>
                      {card.value}
                    </span>
                    {card.delta}
                  </div>
                  <div className='mt-2 truncate'>{card.footer}</div>
                </>
              )}
            </div>
          )
        })}
      </div>

      {/* 2. Unified Hero Trend Chart */}
      <div className='bg-card border-border overflow-hidden rounded-xl border'>
        <div className='border-border/70 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-5'>
          <div className='bg-muted/70 border-border/60 inline-flex h-8 items-center rounded-lg border p-0.5'>
            {METRIC_OPTIONS.map((opt) => {
              const active = metric === opt.value
              return (
                <button
                  key={opt.value}
                  type='button'
                  onClick={() => setMetric(opt.value)}
                  className={cn(
                    'h-7 rounded-md px-3 text-xs font-medium transition-all',
                    active
                      ? 'bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {t(opt.labelKey)}
                </button>
              )
            })}
          </div>

          <div className='flex flex-wrap items-center gap-2'>
            <div className='bg-muted/70 border-border/60 inline-flex h-8 items-center rounded-lg border p-0.5'>
              {(
                [
                  { value: 'model', labelKey: 'By model' },
                  { value: 'total', labelKey: 'Total' },
                ] as const
              ).map((opt) => {
                const active = grouping === opt.value
                return (
                  <button
                    key={opt.value}
                    type='button'
                    onClick={() => setGrouping(opt.value)}
                    className={cn(
                      'h-7 rounded-md px-2.5 text-xs font-medium transition-all',
                      active
                        ? 'bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {t(opt.labelKey)}
                  </button>
                )
              })}
            </div>

            <div className='bg-muted/70 border-border/60 inline-flex h-8 items-center rounded-lg border p-0.5'>
              <button
                type='button'
                onClick={() => setVisual('bar')}
                className={cn(
                  'inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-all',
                  visual === 'bar'
                    ? 'bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <BarChart3 className='size-3.5' aria-hidden='true' />
                {t('Bar')}
              </button>
              <button
                type='button'
                onClick={() => setVisual('area')}
                className={cn(
                  'inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-all',
                  visual === 'area'
                    ? 'bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <AreaChart className='size-3.5' aria-hidden='true' />
                {t('Area')}
              </button>
            </div>
          </div>
        </div>

        <div className='h-[320px] px-3 pt-2 pb-3 sm:h-[360px] sm:px-4 sm:pb-4'>
          {heroChartBody}
        </div>
      </div>

      {/* 3. Side-by-side Attribution Summary: Top Models & Top API Keys */}
      <div className='grid gap-4 xl:grid-cols-2'>
        {/* Top Models */}
        <div className='bg-card border-border overflow-hidden rounded-xl border'>
          <div className='border-border/70 flex items-center justify-between border-b px-5 py-3.5'>
            <h3 className='text-foreground text-[14px] font-medium'>
              {t('Top Models')}
            </h3>
            <Link
              to='/dashboard/$section'
              params={{ section: 'model-details' }}
              className='text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs font-medium transition-colors'
            >
              <span>{t('View all')}</span>
              <ArrowRight className='size-3.5' aria-hidden='true' />
            </Link>
          </div>
          {topModelsBody}
        </div>

        {/* Top API Keys */}
        <div className='bg-card border-border overflow-hidden rounded-xl border'>
          <div className='border-border/70 flex items-center justify-between border-b px-5 py-3.5'>
            <h3 className='text-foreground text-[14px] font-medium'>
              {t('Top API Keys')}
            </h3>
            <Link
              to='/dashboard/$section'
              params={{ section: 'keys' }}
              className='text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs font-medium transition-colors'
            >
              <span>{t('View all')}</span>
              <ArrowRight className='size-3.5' aria-hidden='true' />
            </Link>
          </div>
          {topKeysBody}
        </div>
      </div>
    </div>
  )
}
