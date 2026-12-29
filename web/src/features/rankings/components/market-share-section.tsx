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
import { PieChart } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { getLobeIcon } from '@/lib/lobe-icon'
import { useChartTheme } from '@/lib/use-chart-theme'
import { VCHART_OPTION } from '@/lib/vchart'

import { formatShare, formatTokens } from '../lib/format'
import type { RankingPeriod, VendorRanking, VendorShareSeries } from '../types'
import { ModelLink, VendorLink } from './entity-links'
import { GrowthText } from './growth-text'

const PERIOD_DESCRIPTIONS: Record<RankingPeriod, string> = {
  today: 'Token share by model author across the last 24 hours',
  week: 'Token share by model author across the past few weeks',
  month: 'Token share by model author across the past month',
  year: 'Token share by model author across the past year',
}

/** Stable colour palette for vendors, used in both the share chart and the
 * legend dots. Falls back to a neutral palette for unknown vendors so that
 * future additions still render. */
const VENDOR_COLOURS: Record<string, string> = {
  OpenAI: '#10a37f',
  Anthropic: '#d97757',
  Google: '#4285f4',
  DeepSeek: '#7c5cff',
  Alibaba: '#ff9900',
  xAI: '#1f2937',
  Meta: '#1877f2',
  Moonshot: '#ec4899',
  Zhipu: '#06b6d4',
  Mistral: '#ff7000',
  ByteDance: '#3b82f6',
  Tencent: '#22c55e',
  MiniMax: '#a855f7',
  Cohere: '#fb923c',
  Baidu: '#ef4444',
  Others: '#94a3b8',
}

const FALLBACK_PALETTE = [
  '#0ea5e9',
  '#22c55e',
  '#a855f7',
  '#f97316',
  '#14b8a6',
  '#eab308',
  '#ec4899',
  '#84cc16',
  '#6366f1',
  '#10b981',
  '#f43f5e',
  '#0891b2',
  '#94a3b8',
]

function buildVendorColourMap(names: string[]): Record<string, string> {
  const result: Record<string, string> = {}
  let fallbackIdx = 0
  for (const name of names) {
    if (VENDOR_COLOURS[name]) {
      result[name] = VENDOR_COLOURS[name]
    } else {
      result[name] = FALLBACK_PALETTE[fallbackIdx % FALLBACK_PALETTE.length]
      fallbackIdx += 1
    }
  }
  return result
}

const MAX_VENDORS_IN_LIST = 12

type MarketShareSectionProps = {
  history: VendorShareSeries
  rows: VendorRanking[]
  period: RankingPeriod
}

/**
 * Combined "Market Share" card: a 100%-stacked bar chart showing each
 * vendor's slice of total token volume, paired below with a two-column
 * vendor list.
 */
export function MarketShareSection(props: MarketShareSectionProps) {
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

  const colourMap = useMemo(
    () =>
      buildVendorColourMap([
        ...props.rows.map((v) => v.vendor),
        ...props.history.vendors.map((v) => v.name),
      ]),
    [props.rows, props.history.vendors]
  )

  const orderedPoints = useMemo(() => {
    const order = new Map(
      props.history.vendors.map((v, idx) => [v.name, idx] as const)
    )
    return [...props.history.points].sort((a, b) => {
      const tsCmp = a.ts.localeCompare(b.ts)
      if (tsCmp !== 0) return tsCmp
      return (order.get(a.vendor) ?? 999) - (order.get(b.vendor) ?? 999)
    })
  }, [props.history])

  const spec = useMemo(() => {
    if (orderedPoints.length === 0) return null
    return {
      type: 'bar' as const,
      data: [{ id: 'vendor-share', values: orderedPoints }],
      xField: 'label',
      yField: 'share',
      seriesField: 'vendor',
      stack: true,
      barMaxWidth: 52,
      paddingInner: 0.35,
      paddingOuter: 0.2,
      legends: { visible: false },
      color: { specified: colourMap },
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
          min: 0,
          max: 1,
          label: {
            formatMethod: (val: number | string) =>
              `${Math.round(Number(val) * 100)}%`,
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
                String(datum?.vendor ?? ''),
              value: (datum: Record<string, unknown>) =>
                `${(Number(datum?.share) * 100).toFixed(1)}% · ${formatTokens(Number(datum?.tokens) || 0)}`,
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
                String(datum?.vendor ?? ''),
              value: (datum: Record<string, unknown>) =>
                Number(datum?.share) || 0,
            },
          ],
          updateContent: (
            array: Array<{ key: string; value: string | number }>
          ) => {
            return array
              .filter((item) => Number(item.value) > 0.001)
              .sort((a, b) => Number(b.value) - Number(a.value))
              .map((item) => ({
                key: item.key,
                value: `${(Number(item.value) * 100).toFixed(1)}%`,
              }))
          },
        },
      },
      animationAppear: { duration: 400 },
    }
  }, [chartGridColor, chartTextColor, colourMap, orderedPoints])

  const visible = props.rows.slice(0, MAX_VENDORS_IN_LIST)

  return (
    <section className='border-border/80 bg-card overflow-hidden rounded-2xl border shadow-[0_1px_2px_rgba(20,20,19,0.035),0_4px_12px_-6px_rgba(20,20,19,0.04)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]'>
      {/* Chart block ----------------------------------------------------- */}
      <header className='px-5 pt-5 pb-3 sm:px-6'>
        <div className='flex items-center gap-2'>
          <span className='bg-chart-1/12 text-chart-1 flex size-7 items-center justify-center rounded-lg'>
            <PieChart className='size-3.5' aria-hidden='true' />
          </span>
          <h2 className='text-foreground text-[15.5px] font-semibold tracking-[-0.015em]'>
            {t('Market Share')}
          </h2>
        </div>
        <p className='text-muted-foreground mt-1.5 text-xs sm:text-[13px]'>
          {t(PERIOD_DESCRIPTIONS[props.period])}
        </p>
      </header>

      {visible.length > 0 && (
        <div className='space-y-2.5 px-5 pb-4 sm:px-6'>
          <div className='bg-muted/50 flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full'>
            {visible.map((vendor) => (
              <div
                key={vendor.vendor}
                title={`${vendor.vendor} · ${formatShare(vendor.share)}`}
                style={{
                  width: `${Math.max(vendor.share * 100, 0.8)}%`,
                  backgroundColor: colourMap[vendor.vendor] ?? '#94a3b8',
                }}
                className='h-full transition-all duration-300 first:rounded-l-full last:rounded-r-full'
              />
            ))}
          </div>
          <div className='flex flex-wrap items-center gap-x-4 gap-y-1.5'>
            {visible.map((vendor) => (
              <div
                key={vendor.vendor}
                className='inline-flex items-center gap-1.5 text-[11.5px]'
              >
                <span
                  aria-hidden='true'
                  className='size-2 shrink-0 rounded-full'
                  style={{
                    backgroundColor: colourMap[vendor.vendor] ?? '#94a3b8',
                  }}
                />
                <span className='text-foreground/85 font-medium'>
                  {vendor.vendor}
                </span>
                <span className='text-muted-foreground font-mono tabular-nums'>
                  {formatShare(vendor.share)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className='px-4 pb-5 sm:px-6'>
        <div className='h-56 sm:h-64'>
          {themeReady && spec ? (
            <VChart
              key={`vendor-share-${resolvedTheme}-${props.period}`}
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

      {/* Vendor list block ----------------------------------------------- */}
      <div className='border-border/60 bg-muted/15 border-t'>
        <header className='flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4.5 pb-3 sm:px-6'>
          <h3 className='text-foreground text-sm font-semibold tracking-[-0.01em]'>
            {t('By model author')}
          </h3>
          <p className='text-muted-foreground/80 text-xs'>
            {t('Vendors ranked by aggregated token volume')}
          </p>
        </header>
        {visible.length === 0 ? (
          <div className='text-muted-foreground/80 px-5 py-8 text-center text-sm sm:px-6'>
            {t('No vendor data available')}
          </div>
        ) : (
          <div className='grid grid-cols-1 gap-3 px-5 pb-5 sm:px-6 md:grid-cols-2'>
            {visible.map((vendor) => (
              <VendorCard
                key={vendor.vendor}
                vendor={vendor}
                color={colourMap[vendor.vendor] ?? '#94a3b8'}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

function VendorCard(props: { vendor: VendorRanking; color: string }) {
  const { t } = useTranslation()
  const vendor = props.vendor
  const sharePct = Math.max(2, Math.min(100, vendor.share * 100))

  return (
    <div className='border-border/65 bg-background/85 hover:border-border dark:bg-card/80 flex flex-col gap-3 rounded-xl border p-3.5 transition-colors'>
      <div className='flex items-center gap-3'>
        <span className='text-muted-foreground/75 w-5 shrink-0 font-mono text-xs font-semibold tabular-nums'>
          #{vendor.rank}
        </span>
        <span
          aria-hidden='true'
          className='border-border/70 from-background to-muted/45 dark:from-muted/45 dark:to-muted/20 relative flex size-9 shrink-0 items-center justify-center rounded-xl border bg-gradient-to-b shadow-[0_1px_2px_rgba(20,20,19,0.04)] dark:shadow-none'
        >
          {getLobeIcon(vendor.vendor_icon, 20)}
          <span
            className='ring-background dark:ring-card absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2'
            style={{ backgroundColor: props.color }}
          />
        </span>
        <div className='min-w-0 flex-1'>
          <div className='flex items-center gap-2'>
            <VendorLink
              vendor={vendor.vendor}
              className='text-foreground truncate font-sans text-[14.5px] font-semibold tracking-[-0.015em]'
            >
              {vendor.vendor}
            </VendorLink>
            <span className='text-muted-foreground/80 shrink-0 text-[11px] tabular-nums'>
              {vendor.models_count} {t('models')}
            </span>
          </div>
          {vendor.top_model && (
            <div className='mt-1 flex items-center gap-1.5 text-[11px]'>
              <span className='text-muted-foreground/70 shrink-0'>
                {t('Top model')}
              </span>
              <ModelLink
                modelName={vendor.top_model}
                className='bg-muted/65 text-foreground/85 truncate rounded-md px-1.5 py-0.5 font-mono text-[11px] font-medium'
              >
                {vendor.top_model}
              </ModelLink>
            </div>
          )}
        </div>
        <div className='flex shrink-0 flex-col items-end gap-1 text-right'>
          <div className='flex items-baseline gap-1.5'>
            <span className='text-foreground font-mono text-sm font-semibold tabular-nums'>
              {formatTokens(vendor.total_tokens)}
            </span>
            <span className='text-muted-foreground font-mono text-[11.5px] tabular-nums'>
              {formatShare(vendor.share)}
            </span>
          </div>
          <GrowthText value={vendor.growth_pct} pill />
        </div>
      </div>

      <div className='bg-muted/65 h-1.5 w-full overflow-hidden rounded-full'>
        <div
          className='h-full rounded-full transition-all duration-300'
          style={{
            width: `${sharePct}%`,
            backgroundColor: props.color,
          }}
        />
      </div>
    </div>
  )
}
