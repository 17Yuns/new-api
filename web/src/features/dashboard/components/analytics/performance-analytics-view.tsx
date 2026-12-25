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
import { useQuery } from '@tanstack/react-query'
import { VChart } from '@visactor/react-vchart'
import { Gauge, HeartPulse, Layers, Timer } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { ModelLogo } from '@/features/dashboard/components/model-logo'
import { useVChartThemeReady } from '@/features/dashboard/hooks/use-vchart-theme'
import {
  getDashboardPerfMetricsSummary,
  getPerfMetrics,
  getPerfMetricsSummary,
} from '@/features/performance-metrics/api'
import {
  formatLatency,
  formatThroughput,
  formatUptimePct,
  getSuccessRateDotClass,
  getSuccessRateTextClass,
} from '@/features/performance-metrics/lib/format'
import type { PerformanceSeriesPoint } from '@/features/performance-metrics/types'
import { ROLE } from '@/lib/roles'
import { requireServerSuccess } from '@/lib/server-error-message'
import { formatChartTime } from '@/lib/time'
import { cn } from '@/lib/utils'
import { VCHART_OPTION } from '@/lib/vchart'
import { useAuthStore } from '@/stores/auth-store'

const WINDOW_OPTIONS = [6, 24, 72] as const

export function PerformanceAnalyticsView() {
  const { t } = useTranslation()
  const { themeReady, chartTheme } = useVChartThemeReady()
  const userRole = useAuthStore((state) => state.auth.user?.role)
  const isAdmin = Boolean(userRole && userRole >= ROLE.ADMIN)
  const [windowHours, setWindowHours] = useState<number>(24)
  const [selectedModelName, setSelectedModelName] = useState<string | null>(
    null
  )

  const summaryQuery = useQuery({
    queryKey: ['analytics-perf-summary', isAdmin, windowHours],
    queryFn: async () =>
      requireServerSuccess(
        isAdmin
          ? await getDashboardPerfMetricsSummary(windowHours)
          : await getPerfMetricsSummary(windowHours)
      ),
    staleTime: 60_000,
    retry: false,
  })

  const models = useMemo(
    () => summaryQuery.data?.data.models ?? [],
    [summaryQuery.data]
  )
  const summary = summaryQuery.data?.data.summary

  const activeModel = useMemo(() => {
    if (
      selectedModelName &&
      models.some((m) => m.model_name === selectedModelName)
    ) {
      return selectedModelName
    }
    return models[0]?.model_name ?? null
  }, [models, selectedModelName])

  const detailQuery = useQuery({
    queryKey: ['analytics-perf-detail', activeModel, windowHours],
    queryFn: async () =>
      requireServerSuccess(
        await getPerfMetrics(activeModel ?? '', windowHours)
      ),
    enabled: Boolean(activeModel),
    staleTime: 60_000,
    retry: false,
  })

  const seriesSpec = useMemo(() => {
    const rawSeries: PerformanceSeriesPoint[] =
      detailQuery.data?.data.series ??
      detailQuery.data?.data.groups?.[0]?.series ??
      []
    if (rawSeries.length === 0) return null

    const latencyLabel = t('Average latency')
    const ttftLabel = t('Average TTFT')
    const values: Array<{ Time: string; Metric: string; Value: number }> = []
    for (const pt of rawSeries) {
      const label = formatChartTime(pt.ts, 'hour')
      values.push({
        Time: label,
        Metric: latencyLabel,
        Value: Math.round(pt.avg_latency_ms || 0),
      })
      if (pt.avg_ttft_ms > 0) {
        values.push({
          Time: label,
          Metric: ttftLabel,
          Value: Math.round(pt.avg_ttft_ms),
        })
      }
    }

    return {
      type: 'area',
      data: [{ id: 'perfSeries', values }],
      xField: 'Time',
      yField: 'Value',
      seriesField: 'Metric',
      stack: false,
      padding: { top: 12, right: 12, bottom: 4, left: 6 },
      color: {
        type: 'ordinal',
        domain: [latencyLabel, ttftLabel],
        range: ['#6B9ED4', '#D97757'],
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
      area: { style: { fillOpacity: 0.12, curveType: 'monotone' } },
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
                String(datum?.Metric ?? ''),
              value: (datum: Record<string, unknown>) =>
                `${Math.round(Number(datum?.Value) || 0)} ms`,
            },
          ],
        },
      },
      background: { fill: 'transparent' },
      animation: true,
    }
  }, [detailQuery.data, t])

  const loading = summaryQuery.isLoading

  const kpis = [
    {
      key: 'success',
      title: t('Success rate'),
      icon: HeartPulse,
      value: formatUptimePct(summary?.success_rate ?? Number.NaN),
      valueClass: getSuccessRateTextClass(summary?.success_rate ?? Number.NaN),
    },
    {
      key: 'latency',
      title: t('Average latency'),
      icon: Timer,
      value: formatLatency(summary?.avg_latency_ms ?? 0),
      valueClass: 'text-foreground',
    },
    {
      key: 'throughput',
      title: t('Throughput'),
      icon: Gauge,
      value: formatThroughput(summary?.avg_tps ?? 0),
      valueClass: 'text-foreground',
    },
    {
      key: 'models',
      title: t('Monitored models'),
      icon: Layers,
      value: String(models.length),
      valueClass: 'text-foreground',
    },
  ]

  let modelListBody: React.ReactNode
  if (loading) {
    modelListBody = (
      <div className='divide-border/60 divide-y'>
        {Array.from({ length: 6 }, (_, idx) => (
          <div key={idx} className='px-5 py-3.5'>
            <Skeleton className='h-5 w-full' />
          </div>
        ))}
      </div>
    )
  } else if (models.length === 0) {
    modelListBody = (
      <div className='text-muted-foreground py-16 text-center text-xs'>
        {t('No performance data available')}
      </div>
    )
  } else {
    modelListBody = (
      <div className='divide-border/60 max-h-[420px] divide-y overflow-y-auto'>
        {models.map((model) => {
          const isSelected = activeModel === model.model_name
          return (
            <button
              key={model.model_name}
              type='button'
              onClick={() => setSelectedModelName(model.model_name)}
              className={cn(
                'flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors',
                isSelected ? 'bg-accent/75' : 'hover:bg-muted/40'
              )}
            >
              <div className='flex min-w-0 items-center gap-2.5'>
                <ModelLogo modelName={model.model_name} framed />
                <span className='text-foreground truncate font-mono text-[13px] font-medium'>
                  {model.model_name}
                </span>
              </div>

              <div className='flex shrink-0 items-center gap-4 font-mono text-xs tabular-nums'>
                <span className='inline-flex items-center gap-1.5'>
                  <span
                    className={cn(
                      'size-1.5 shrink-0 rounded-full',
                      getSuccessRateDotClass(model.success_rate)
                    )}
                    aria-hidden='true'
                  />
                  <span className={getSuccessRateTextClass(model.success_rate)}>
                    {formatUptimePct(model.success_rate)}
                  </span>
                </span>
                <span className='text-muted-foreground w-14 text-right'>
                  {formatLatency(model.avg_latency_ms)}
                </span>
                <span className='text-muted-foreground hidden w-20 text-right sm:inline'>
                  {formatThroughput(model.avg_tps)}
                </span>
              </div>
            </button>
          )
        })}
      </div>
    )
  }

  let trendBody: React.ReactNode
  if (detailQuery.isLoading || loading) {
    trendBody = <Skeleton className='h-full w-full rounded-lg' />
  } else if (!seriesSpec) {
    trendBody = (
      <div className='text-muted-foreground flex h-full items-center justify-center px-4 text-center text-xs'>
        {t('Select a model to inspect hourly latency and TTFT')}
      </div>
    )
  } else if (themeReady) {
    trendBody = (
      <VChart
        key={`perf-${activeModel}-${windowHours}-${chartTheme}`}
        spec={{
          ...seriesSpec,
          theme: chartTheme,
          background: 'transparent',
        }}
        option={VCHART_OPTION}
      />
    )
  } else {
    trendBody = null
  }

  return (
    <div className='space-y-4'>
      <div className='flex items-center justify-end'>
        <div className='bg-muted/70 border-border/60 inline-flex h-8 items-center rounded-lg border p-0.5'>
          {WINDOW_OPTIONS.map((hours) => {
            const active = windowHours === hours
            return (
              <button
                key={hours}
                type='button'
                onClick={() => setWindowHours(hours)}
                className={cn(
                  'h-7 rounded-md px-3 text-xs font-medium transition-all',
                  active
                    ? 'bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {t('Last {{hours}}h', { hours })}
              </button>
            )
          })}
        </div>
      </div>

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
              {loading ? (
                <Skeleton className='mt-3 h-7 w-24' />
              ) : (
                <div
                  className={cn(
                    'mt-2.5 truncate font-mono text-[24px] leading-tight font-semibold tracking-[-0.02em] tabular-nums',
                    card.valueClass
                  )}
                >
                  {card.value}
                </div>
              )}
            </div>
          )
        })}
      </div>

      <div className='grid gap-4 xl:grid-cols-12'>
        <div className='bg-card border-border overflow-hidden rounded-xl border xl:col-span-5'>
          <div className='border-border/70 flex items-center justify-between border-b px-5 py-3.5'>
            <h3 className='text-foreground text-[14px] font-medium'>
              {t('Model Health')}
            </h3>
            <span className='text-muted-foreground text-xs'>
              {t('Last {{hours}}h', { hours: windowHours })}
            </span>
          </div>
          {modelListBody}
        </div>

        <div className='bg-card border-border overflow-hidden rounded-xl border xl:col-span-7'>
          <div className='border-border/70 flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3.5'>
            <h3 className='text-foreground text-[14px] font-medium'>
              {t('Latency & TTFT Trend')}
            </h3>
            {activeModel && (
              <span className='bg-muted text-foreground inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-mono text-xs'>
                <ModelLogo modelName={activeModel} size={14} />
                {activeModel}
              </span>
            )}
          </div>
          <div className='h-[360px] px-3 pt-2 pb-3 sm:h-[400px] sm:px-4 sm:pb-4'>
            {trendBody}
          </div>
        </div>
      </div>
    </div>
  )
}
