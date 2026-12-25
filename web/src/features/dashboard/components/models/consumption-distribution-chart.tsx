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
import { AreaChart, BarChart3 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { useThemeCustomization } from '@/context/theme-customization-provider'
import { useTheme } from '@/context/theme-provider'
import {
  CONSUMPTION_DISTRIBUTION_CHART_OPTIONS,
  DEFAULT_TIME_GRANULARITY,
} from '@/features/dashboard/constants'
import { processChartData } from '@/features/dashboard/lib'
import type {
  ConsumptionDistributionChartType,
  QuotaDataItem,
} from '@/features/dashboard/types'
import { useThemeRadiusPx } from '@/lib/theme-radius'
import type { TimeGranularity } from '@/lib/time'
import { cn } from '@/lib/utils'
import { VCHART_OPTION } from '@/lib/vchart'

let themeManagerPromise: Promise<
  (typeof import('@visactor/vchart'))['ThemeManager']
> | null = null

interface ConsumptionDistributionChartProps {
  data: QuotaDataItem[]
  loading?: boolean
  timeGranularity?: TimeGranularity
  defaultChartType?: ConsumptionDistributionChartType
}

const CHART_TYPE_ICONS: Record<
  ConsumptionDistributionChartType,
  typeof BarChart3
> = {
  bar: BarChart3,
  area: AreaChart,
}

export function ConsumptionDistributionChart(
  props: ConsumptionDistributionChartProps
) {
  const { t } = useTranslation()
  const { resolvedTheme } = useTheme()
  const { customization } = useThemeCustomization()
  const chartRadius = useThemeRadiusPx(
    '--radius-md',
    `${customization.preset}:${customization.radius}`
  )
  const [chartTypeOverride, setChartTypeOverride] = useState<{
    base?: ConsumptionDistributionChartType
    value: ConsumptionDistributionChartType
  } | null>(null)
  const chartType =
    chartTypeOverride && chartTypeOverride.base === props.defaultChartType
      ? chartTypeOverride.value
      : (props.defaultChartType ?? 'bar')
  const [themeReady, setThemeReady] = useState(false)
  const themeManagerRef = useRef<
    (typeof import('@visactor/vchart'))['ThemeManager'] | null
  >(null)
  const timeGranularity = props.timeGranularity ?? DEFAULT_TIME_GRANULARITY

  useEffect(() => {
    const updateTheme = async () => {
      setThemeReady(false)

      if (!themeManagerPromise) {
        themeManagerPromise = import('@visactor/vchart').then(
          (m) => m.ThemeManager
        )
      }

      const ThemeManager = await themeManagerPromise
      themeManagerRef.current = ThemeManager
      ThemeManager.setCurrentTheme(resolvedTheme === 'dark' ? 'dark' : 'light')
      setThemeReady(true)
    }

    updateTheme()
  }, [resolvedTheme])

  const chartData = useMemo(
    () =>
      processChartData(
        props.loading ? [] : props.data,
        timeGranularity,
        t,
        chartRadius
      ),
    [props.data, props.loading, timeGranularity, t, chartRadius]
  )
  const spec = chartType === 'bar' ? chartData.spec_line : chartData.spec_area
  const specType = typeof spec?.type === 'string' ? spec.type : chartType
  const isEmpty = !props.loading && props.data.length === 0
  const chartKey = [
    chartType,
    specType,
    props.loading ? 'loading' : 'ready',
    props.data.length,
    resolvedTheme,
    customization.preset,
  ].join('-')

  let chartBody: React.ReactNode = null
  if (props.loading) {
    chartBody = <Skeleton className='h-full w-full rounded-lg' />
  } else if (isEmpty) {
    chartBody = (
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
  } else if (themeReady && spec) {
    chartBody = (
      <VChart
        key={chartKey}
        spec={{
          ...spec,
          theme: resolvedTheme === 'dark' ? 'dark' : 'light',
          background: 'transparent',
        }}
        option={VCHART_OPTION}
      />
    )
  }

  return (
    <div className='bg-card border-border overflow-hidden rounded-xl border'>
      <div className='border-border/70 flex w-full flex-col gap-2.5 border-b px-4 py-3.5 sm:px-5 sm:py-4 lg:flex-row lg:items-center lg:justify-between'>
        <div className='flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5'>
          <h3 className='text-foreground text-[14px] font-medium'>
            {t('Quota Distribution')}
          </h3>
          <span className='text-muted-foreground font-mono text-xs tabular-nums'>
            {t('Total:')} {chartData.totalQuotaDisplay}
          </span>
        </div>

        <div className='bg-muted/70 border-border/60 inline-flex h-8 w-full overflow-x-auto rounded-lg border p-0.5 sm:w-auto'>
          {CONSUMPTION_DISTRIBUTION_CHART_OPTIONS.map((item) => {
            const Icon = CHART_TYPE_ICONS[item.value]
            const active = chartType === item.value
            return (
              <button
                key={item.value}
                type='button'
                onClick={() =>
                  setChartTypeOverride({
                    base: props.defaultChartType,
                    value: item.value,
                  })
                }
                className={cn(
                  'inline-flex flex-1 shrink-0 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-medium transition-all sm:flex-none',
                  active
                    ? 'bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Icon className='size-3.5 stroke-[1.7]' aria-hidden='true' />
                {t(item.labelKey)}
              </button>
            )
          })}
        </div>
      </div>

      <div className='h-[300px] px-3 pt-2 pb-3 sm:h-[340px] sm:px-4 sm:pb-4'>
        {chartBody}
      </div>
    </div>
  )
}
