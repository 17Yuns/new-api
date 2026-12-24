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
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { Eye, EyeOff } from 'lucide-react'
import { useState, useCallback, useMemo, lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'

import { SectionPageLayout } from '@/components/layout'
import { FadeIn } from '@/components/page-transition'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { ROLE } from '@/lib/roles'
import { getRollingDateRange, type TimeGranularity } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

import { ModelsChartPreferences } from './components/models/models-chart-preferences'
import { ModelsFilter } from './components/models/models-filter-dialog'
import { OverviewDashboard } from './components/overview/overview-dashboard'
import { DEFAULT_TIME_GRANULARITY, TIME_RANGE_PRESETS } from './constants'
import {
  buildDefaultDashboardFilters,
  getDefaultDays,
  getSavedChartPreferences,
  getSavedGranularity,
  saveChartPreferences,
} from './lib'
import {
  type DashboardSectionId,
  DASHBOARD_DEFAULT_SECTION,
  DASHBOARD_SECTION_IDS,
} from './section-registry'
import type {
  DashboardChartPreferences,
  DashboardFilters,
  QuotaDataItem,
  UserChartsFilters,
} from './types'

const route = getRouteApi('/_authenticated/dashboard/$section')

const HERO_STAT_FALLBACK_KEYS = ['quota', 'count', 'tokens'] as const
const DETAIL_STAT_FALLBACK_KEYS = [
  'cache-read',
  'cache-creation',
  'average-rpm',
  'average-tpm',
] as const
const PERFORMANCE_METRIC_FALLBACK_KEYS = [
  'success-rate',
  'average-latency',
  'throughput',
] as const
const PERFORMANCE_MODEL_FALLBACK_KEYS = [
  'primary-model',
  'secondary-model',
] as const

const LazyLogStatCards = lazy(() =>
  import('./components/models/log-stat-cards').then((m) => ({
    default: m.LogStatCards,
  }))
)

const LazyModelCharts = lazy(() =>
  import('./components/models/model-charts').then((m) => ({
    default: m.ModelCharts,
  }))
)

const LazyConsumptionDistributionChart = lazy(() =>
  import('./components/models/consumption-distribution-chart').then((m) => ({
    default: m.ConsumptionDistributionChart,
  }))
)

const LazyPerformanceOverview = lazy(() =>
  import('./components/models/performance-overview').then((m) => ({
    default: m.PerformanceOverview,
  }))
)

const LazyUserCharts = lazy(() =>
  import('./components/users/user-charts').then((m) => ({
    default: m.UserCharts,
  }))
)

const LazyFlowCharts = lazy(() =>
  import('./components/flow/flow-charts').then((m) => ({
    default: m.FlowCharts,
  }))
)

function granularityForRangeDays(days: number): TimeGranularity {
  if (days <= 1) return 'hour'
  if (days >= 29) return 'week'
  return 'day'
}

function detectQuickRangeDays(filters: DashboardFilters): number | null {
  const start = filters.start_timestamp
  const end = filters.end_timestamp
  if (!start || !end) return null
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000)
  return TIME_RANGE_PRESETS.some((preset) => preset.days === days) ? days : null
}

function LogStatCardsFallback() {
  return (
    <div className='space-y-3'>
      <div className='grid gap-3.5 md:grid-cols-3'>
        {HERO_STAT_FALLBACK_KEYS.map((key) => (
          <div
            key={key}
            className='bg-card border-border rounded-xl border p-5'
          >
            <Skeleton className='h-3.5 w-20' />
            <Skeleton className='mt-3 h-8 w-28' />
            <Skeleton className='mt-2.5 h-3.5 w-32' />
          </div>
        ))}
      </div>
      <div className='bg-card border-border divide-border grid grid-cols-2 divide-y rounded-xl border lg:grid-cols-4 lg:divide-x lg:divide-y-0'>
        {DETAIL_STAT_FALLBACK_KEYS.map((key) => (
          <div key={key} className='px-5 py-3.5'>
            <Skeleton className='h-3.5 w-20' />
            <Skeleton className='mt-2 h-6 w-20' />
          </div>
        ))}
      </div>
    </div>
  )
}

function ModelChartsFallback() {
  return (
    <div className='bg-card border-border overflow-hidden rounded-xl border'>
      <div className='border-border/70 flex items-center justify-between border-b px-5 py-4'>
        <Skeleton className='h-5 w-36' />
        <Skeleton className='h-8 w-56 rounded-lg' />
      </div>
      <div className='h-96 p-4'>
        <Skeleton className='h-full w-full rounded-lg' />
      </div>
    </div>
  )
}

function PerformanceOverviewFallback() {
  return (
    <div className='bg-card border-border overflow-hidden rounded-xl border'>
      <div className='flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3.5'>
        <Skeleton className='h-4 w-24' />
        {PERFORMANCE_METRIC_FALLBACK_KEYS.map((key) => (
          <div key={key} className='flex items-center gap-1.5'>
            <Skeleton className='h-3 w-14' />
            <Skeleton className='h-4 w-16' />
          </div>
        ))}
        <div className='ms-auto flex items-center gap-2'>
          {PERFORMANCE_MODEL_FALLBACK_KEYS.map((key) => (
            <Skeleton key={key} className='h-6 w-28 rounded-lg' />
          ))}
        </div>
      </div>
    </div>
  )
}

const SECTION_META: Record<DashboardSectionId, { titleKey: string }> = {
  overview: {
    titleKey: 'Overview',
  },
  models: {
    titleKey: 'Model Call Analytics',
  },
  flow: {
    titleKey: 'Flow',
  },
  users: {
    titleKey: 'User Analytics',
  },
}

export function Dashboard() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const params = route.useParams()
  const userRole = useAuthStore((state) => state.auth.user?.role)
  const activeSection = (params.section ??
    DASHBOARD_DEFAULT_SECTION) as DashboardSectionId

  const [modelData, setModelData] = useState<QuotaDataItem[]>([])
  const [dataLoading, setDataLoading] = useState(false)
  const [chartPreferences, setChartPreferences] =
    useState<DashboardChartPreferences>(() => getSavedChartPreferences())
  const [modelFilters, setModelFilters] = useState<DashboardFilters>(() =>
    buildDefaultDashboardFilters(getSavedChartPreferences())
  )
  const [userChartsFilters, setUserChartsFilters] = useState<UserChartsFilters>(
    () => {
      const granularity = getSavedGranularity()
      return {
        timeGranularity: granularity,
        selectedRange: getDefaultDays(granularity),
        topUserLimit: 10,
      }
    }
  )
  const [flowSensitiveVisible, setFlowSensitiveVisible] = useState(true)

  const handleFilterChange = useCallback((filters: DashboardFilters) => {
    setModelFilters(filters)
  }, [])

  const handleResetFilters = useCallback(() => {
    setModelFilters(buildDefaultDashboardFilters(chartPreferences))
  }, [chartPreferences])

  const handleQuickRangeSelect = useCallback((days: number) => {
    const { start, end } = getRollingDateRange(days)
    setModelFilters((prev) => ({
      ...prev,
      start_timestamp: start,
      end_timestamp: end,
      time_granularity: granularityForRangeDays(days),
    }))
  }, [])

  const handleDataUpdate = useCallback(
    (data: QuotaDataItem[], loading: boolean) => {
      setModelData(data)
      setDataLoading(loading)
    },
    []
  )

  const handleChartPreferencesChange = useCallback(
    (preferences: DashboardChartPreferences) => {
      setChartPreferences(preferences)
      setModelFilters(buildDefaultDashboardFilters(preferences))
      saveChartPreferences(preferences)
    },
    []
  )

  const isAdmin = Boolean(userRole && userRole >= ROLE.ADMIN)
  const visibleSections = useMemo(
    () =>
      DASHBOARD_SECTION_IDS.filter(
        (section) => section !== 'overview' && (section !== 'users' || isAdmin)
      ),
    [isAdmin]
  )
  const handleSectionChange = useCallback(
    (section: string) => {
      void navigate({
        to: '/dashboard/$section',
        params: { section: section as DashboardSectionId },
      })
    },
    [navigate]
  )

  const activeQuickRangeDays = useMemo(
    () => detectQuickRangeDays(modelFilters),
    [modelFilters]
  )
  const hasCustomFilter =
    Boolean(modelFilters.username?.trim()) || activeQuickRangeDays === null

  const quickRangeControl = (
    <div
      role='group'
      aria-label={t('Quick Range')}
      className='bg-muted/70 border-border/60 inline-flex h-8 items-center rounded-lg border p-0.5'
    >
      {TIME_RANGE_PRESETS.map((preset) => {
        const active = activeQuickRangeDays === preset.days
        return (
          <button
            key={preset.days}
            type='button'
            aria-pressed={active}
            onClick={() => handleQuickRangeSelect(preset.days)}
            className={cn(
              'h-7 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-all',
              active
                ? 'bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {t(preset.label)}
          </button>
        )
      })}
    </div>
  )

  const showSectionTabs =
    activeSection !== 'overview' && visibleSections.length > 1
  const modelActions =
    activeSection === 'models' ? (
      <>
        {quickRangeControl}
        <ModelsFilter
          preferences={chartPreferences}
          currentFilters={modelFilters}
          onFilterChange={handleFilterChange}
          onReset={handleResetFilters}
          hasActiveIndicator={hasCustomFilter}
        />
        <ModelsChartPreferences
          preferences={chartPreferences}
          onPreferencesChange={handleChartPreferencesChange}
        />
      </>
    ) : null
  const flowActions =
    activeSection === 'flow' ? (
      <>
        {quickRangeControl}
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant='outline'
                size='icon-sm'
                onClick={() => setFlowSensitiveVisible((prev) => !prev)}
                aria-label={
                  flowSensitiveVisible
                    ? t('Hide sensitive data')
                    : t('Show sensitive data')
                }
                className='text-muted-foreground hover:text-foreground size-8 rounded-lg shadow-none'
              />
            }
          >
            {flowSensitiveVisible ? (
              <Eye className='size-4' />
            ) : (
              <EyeOff className='size-4' />
            )}
          </TooltipTrigger>
          <TooltipContent>
            {flowSensitiveVisible
              ? t('Hide sensitive data')
              : t('Show sensitive data')}
          </TooltipContent>
        </Tooltip>
        <ModelsFilter
          preferences={chartPreferences}
          currentFilters={modelFilters}
          onFilterChange={handleFilterChange}
          onReset={handleResetFilters}
          hasActiveIndicator={hasCustomFilter}
          titleKey='Flow Filters'
          descriptionKey='Filter the traffic flow view by time range and user.'
        />
      </>
    ) : null
  const sectionActions = modelActions ?? flowActions

  if (activeSection === 'overview') {
    return <OverviewDashboard />
  }

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t('Analytics')}</SectionPageLayout.Title>
      {sectionActions != null && (
        <SectionPageLayout.Actions>{sectionActions}</SectionPageLayout.Actions>
      )}
      <SectionPageLayout.Content>
        <div className='space-y-5 pb-6'>
          <div className='space-y-4'>
            <p className='text-muted-foreground -mt-1 text-[13.5px]'>
              {t(
                'Track token spend, model calls, cache hits, and traffic flow.'
              )}
            </p>

            {showSectionTabs && (
              <div
                role='tablist'
                aria-label={t('Analytics')}
                className='border-border flex items-center gap-6 overflow-x-auto border-b'
              >
                {visibleSections.map((section) => {
                  const isActive = activeSection === section
                  return (
                    <button
                      key={section}
                      type='button'
                      role='tab'
                      aria-selected={isActive}
                      onClick={() => handleSectionChange(section)}
                      className={cn(
                        'relative -mb-px shrink-0 border-b-2 pb-2.5 text-[13.5px] transition-colors outline-none',
                        isActive
                          ? 'border-foreground text-foreground font-medium'
                          : 'text-muted-foreground hover:text-foreground border-transparent font-normal'
                      )}
                    >
                      {t(SECTION_META[section].titleKey)}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {activeSection === 'models' && (
            <div className='space-y-4'>
              <FadeIn>
                <Suspense fallback={<LogStatCardsFallback />}>
                  <LazyLogStatCards
                    filters={modelFilters}
                    onDataUpdate={handleDataUpdate}
                  />
                </Suspense>
              </FadeIn>
              {isAdmin && (
                <FadeIn delay={0.04}>
                  <Suspense fallback={<PerformanceOverviewFallback />}>
                    <LazyPerformanceOverview />
                  </Suspense>
                </FadeIn>
              )}
              <FadeIn delay={0.08}>
                <Suspense fallback={<ModelChartsFallback />}>
                  <LazyConsumptionDistributionChart
                    data={modelData}
                    loading={dataLoading}
                    defaultChartType={
                      chartPreferences.consumptionDistributionChart
                    }
                    timeGranularity={
                      modelFilters.time_granularity || DEFAULT_TIME_GRANULARITY
                    }
                  />
                </Suspense>
              </FadeIn>
              <FadeIn delay={0.12}>
                <Suspense fallback={<ModelChartsFallback />}>
                  <LazyModelCharts
                    data={modelData}
                    loading={dataLoading}
                    defaultChartTab={chartPreferences.modelAnalyticsChart}
                    timeGranularity={
                      modelFilters.time_granularity || DEFAULT_TIME_GRANULARITY
                    }
                  />
                </Suspense>
              </FadeIn>
            </div>
          )}
          {activeSection === 'users' && (
            <FadeIn>
              <Suspense fallback={<ModelChartsFallback />}>
                <LazyUserCharts
                  filters={userChartsFilters}
                  onFiltersChange={setUserChartsFilters}
                />
              </Suspense>
            </FadeIn>
          )}
          {activeSection === 'flow' && (
            <FadeIn>
              <Suspense fallback={<ModelChartsFallback />}>
                <LazyFlowCharts
                  filters={modelFilters}
                  sensitiveVisible={flowSensitiveVisible}
                />
              </Suspense>
            </FadeIn>
          )}
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
