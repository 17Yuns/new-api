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
import { BarChart3, Trophy } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { useChartTheme } from '@/lib/use-chart-theme'
import { VCHART_OPTION } from '@/lib/vchart'

import { formatTokens } from '../lib/format'
import type { ModelHistorySeries, ModelRanking, RankingPeriod } from '../types'
import { ModelLeaderboard } from './model-leaderboard'

const PERIOD_DESCRIPTIONS: Record<RankingPeriod, string> = {
  today: 'Hourly token usage by model across the last 24 hours',
  week: 'Weekly token usage by model across the past few weeks',
  month: 'Daily token usage by model across the past month',
  year: 'Weekly token usage by model across the past year',
}

/** Curated warm-editorial palette shared between the stacked bar chart and the
 * leaderboard below so every bar segment maps 1-to-1 to a ranked model. */
const MODEL_PALETTE = [
  '#d97757',
  '#10a37f',
  '#4f6ef7',
  '#7c5cff',
  '#e09f3e',
  '#0ea5e9',
  '#e05a7a',
  '#64748b',
  '#14b8a6',
  '#6366f1',
  '#f59e0b',
  '#94a3b8',
]

function buildModelColorMap(names: string[]): Record<string, string> {
  const result: Record<string, string> = {}
  let idx = 0
  for (const name of names) {
    if (!result[name]) {
      result[name] = MODEL_PALETTE[idx % MODEL_PALETTE.length]
      idx += 1
    }
  }
  return result
}

const TOOLTIP_MAX_ROWS = 10
const LEGEND_MAX_ITEMS = 8

type ModelsSectionProps = {
  history: ModelHistorySeries
  rows: ModelRanking[]
  period: RankingPeriod
}

/**
 * Combined "Top Models" card: a stacked bar chart showing token usage by
 * model over time with curated editorial colors, paired below with a
 * two-column LLM Leaderboard sharing the exact same color key.
 */
export function ModelsSection(props: ModelsSectionProps) {
  const { t } = useTranslation()
  const { resolvedTheme, themeReady } = useChartTheme()
  const chartTextColor =
    resolvedTheme === 'dark'
      ? 'rgba(255, 255, 255, 0.62)'
      : 'rgba(20, 20, 19, 0.52)'
  const chartGridColor =
    resolvedTheme === 'dark'
      ? 'rgba(255, 255, 255, 0.08)'
      : 'rgba(20, 20, 19, 0.08)'

  const colorMap = useMemo(() => {
    const names = [
      ...props.rows.map((r) => r.model_name),
      ...props.history.models.map((m) => m.name),
    ]
    return buildModelColorMap(names)
  }, [props.rows, props.history.models])

  // Order points so the largest model appears at the bottom of every stack.
  const orderedPoints = useMemo(() => {
    const order = new Map(
      props.history.models.map((m, idx) => [m.name, idx] as const)
    )
    return [...props.history.points].sort((a, b) => {
      const tsCmp = a.ts.localeCompare(b.ts)
      if (tsCmp !== 0) return tsCmp
      return (order.get(a.model) ?? 999) - (order.get(b.model) ?? 999)
    })
  }, [props.history])

  const totalTokens = useMemo(
    () => props.rows.reduce((s, r) => s + r.total_tokens, 0),
    [props.rows]
  )

  const legendItems = useMemo(
    () => props.history.models.slice(0, LEGEND_MAX_ITEMS),
    [props.history.models]
  )

  const spec = useMemo(() => {
    if (orderedPoints.length === 0) return null
    return {
      type: 'bar' as const,
      data: [{ id: 'models-history', values: orderedPoints }],
      xField: 'label',
      yField: 'tokens',
      seriesField: 'model',
      stack: true,
      barMaxWidth: 52,
      paddingInner: 0.35,
      paddingOuter: 0.2,
      legends: { visible: false },
      color: { specified: colorMap },
      axes: [
        {
          orient: 'bottom',
          label: {
            style: { fill: chartTextColor, fontSize: 11 },
            autoHide: true,
            autoLimit: true,
          },
          tick: { visible: false },
          domainLine: { style: { stroke: chartGridColor } },
        },
        {
          orient: 'left',
          label: {
            formatMethod: (val: number | string) => formatTokens(Number(val)),
            style: { fill: chartTextColor, fontSize: 11 },
          },
          grid: {
            visible: true,
            style: { lineDash: [3, 3], stroke: chartGridColor },
          },
          domainLine: { visible: false },
          tick: { visible: false },
        },
      ],
      tooltip: {
        mark: {
          content: [
            {
              key: (datum: Record<string, unknown>) =>
                String(datum?.model ?? ''),
              value: (datum: Record<string, unknown>) =>
                formatTokens(Number(datum?.tokens) || 0),
            },
          ],
        },
        dimension: {
          title: {
            value: (datum: Record<string, unknown>) =>
              String(datum?.label ?? ''),
          },
          content: [
            {
              key: (datum: Record<string, unknown>) =>
                String(datum?.model ?? ''),
              value: (datum: Record<string, unknown>) =>
                Number(datum?.tokens) || 0,
            },
          ],
          updateContent: (
            array: Array<{ key: string; value: string | number }>
          ) => {
            array.sort((a, b) => Number(b.value) - Number(a.value))
            const sum = array.reduce((s, x) => s + (Number(x.value) || 0), 0)
            const visible = array.slice(0, TOOLTIP_MAX_ROWS)
            const overflow = array.slice(TOOLTIP_MAX_ROWS)
            const result = visible.map((item) => ({
              key: item.key,
              value: formatTokens(Number(item.value) || 0),
            }))
            if (overflow.length > 0) {
              const otherSum = overflow.reduce(
                (s, item) => s + (Number(item.value) || 0),
                0
              )
              result.push({
                key: t('+{{count}} more', { count: overflow.length }),
                value: formatTokens(otherSum),
              })
            }
            result.unshift({ key: t('Total:'), value: formatTokens(sum) })
            return result
          },
        },
      },
      animationAppear: { duration: 400 },
    }
  }, [chartGridColor, chartTextColor, colorMap, orderedPoints, t])

  return (
    <section className='border-border/80 bg-card overflow-hidden rounded-2xl border shadow-[0_1px_2px_rgba(20,20,19,0.035),0_4px_12px_-6px_rgba(20,20,19,0.04)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]'>
      {/* Chart block ----------------------------------------------------- */}
      <header className='flex flex-wrap items-start justify-between gap-4 px-5 pt-5 pb-3 sm:px-6'>
        <div className='min-w-0 flex-1'>
          <div className='flex items-center gap-2'>
            <span className='bg-chart-1/12 text-chart-1 flex size-7 items-center justify-center rounded-lg'>
              <BarChart3 className='size-3.5' aria-hidden='true' />
            </span>
            <h2 className='text-foreground text-[15.5px] font-semibold tracking-[-0.015em]'>
              {t('Top Models')}
            </h2>
          </div>
          <p className='text-muted-foreground mt-1.5 text-xs sm:text-[13px]'>
            {t(PERIOD_DESCRIPTIONS[props.period])}
          </p>
        </div>
        <div className='shrink-0 text-right'>
          <div className='text-foreground font-mono text-2xl leading-tight font-semibold tracking-[-0.025em] tabular-nums'>
            {formatTokens(totalTokens)}
          </div>
          <div className='text-muted-foreground/75 mt-0.5 text-[10.5px] font-medium tracking-wider uppercase'>
            {t('tokens')}
          </div>
        </div>
      </header>

      {legendItems.length > 0 && (
        <div className='flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 pb-3 sm:px-6'>
          {legendItems.map((item) => (
            <div
              key={item.name}
              className='text-muted-foreground inline-flex items-center gap-1.5 text-[11.5px]'
            >
              <span
                aria-hidden='true'
                className='size-2 shrink-0 rounded-full'
                style={{ backgroundColor: colorMap[item.name] }}
              />
              <span className='max-w-[160px] truncate font-medium'>
                {item.name}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className='px-4 pb-5 sm:px-6'>
        <div className='h-56 sm:h-64'>
          {themeReady && spec ? (
            <VChart
              key={`models-history-${resolvedTheme}-${props.period}`}
              spec={{
                ...spec,
                theme: resolvedTheme === 'dark' ? 'dark' : 'light',
                background: 'transparent',
              }}
              option={VCHART_OPTION}
            />
          ) : (
            <div className='border-border/60 bg-muted/20 text-muted-foreground flex h-full items-center justify-center rounded-xl border border-dashed text-xs'>
              {t('No history data available')}
            </div>
          )}
        </div>
      </div>

      {/* Leaderboard block ----------------------------------------------- */}
      <div className='border-border/60 bg-muted/15 border-t'>
        <header className='flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4.5 pb-2.5 sm:px-6'>
          <h3 className='text-foreground inline-flex items-center gap-2 text-sm font-semibold tracking-[-0.01em]'>
            <Trophy className='size-3.5 text-amber-500' aria-hidden='true' />
            {t('LLM Leaderboard')}
          </h3>
          <p className='text-muted-foreground/80 text-xs'>
            {t('Compare the most popular models on the platform')}
          </p>
        </header>
        {props.rows.length === 0 ? (
          <div className='text-muted-foreground/80 px-5 py-8 text-center text-sm sm:px-6'>
            {t('No models match the selected filters')}
          </div>
        ) : (
          <div className='px-3 pt-1 pb-4 sm:px-4 sm:pb-5'>
            <ModelLeaderboard rows={props.rows} colorMap={colorMap} />
          </div>
        )}
      </div>
    </section>
  )
}
