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
import { getRouteApi } from '@tanstack/react-router'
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
import {
  computeTimeRange,
  getRollingDateRange,
  type TimeGranularity,
} from '@/lib/time'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

import { getFlowQuotaDates, getUserQuotaDates } from './api'
import { ModelsChartPreferences } from './components/models/models-chart-preferences'
import { ModelsFilter } from './components/models/models-filter-dialog'
import { OverviewDashboard } from './components/overview/overview-dashboard'
import { DEFAULT_TIME_GRANULARITY, TIME_RANGE_PRESETS } from './constants'
import {
  buildDefaultDashboardFilters,
  buildQueryParams,
  getDefaultDays,
  getSavedChartPreferences,
  getSavedGranularity,
  saveChartPreferences,
} from './lib'
import {
  type DashboardSectionId,
  DASHBOARD_DEFAULT_SECTION,
} from './section-registry'
import type {
  DashboardChartPreferences,
  DashboardFilters,
  UserChartsFilters,
} from './types'

const route = getRouteApi('/_authenticated/dashboard/$section')

const LazyAnalyticsOverviewView = lazy(() =>
  import('./components/analytics/analytics-overview-view').then((m) => ({
    default: m.AnalyticsOverviewView,
  }))
)

const LazyModelDetailsView = lazy(() =>
  import('./components/analytics/model-details-view').then((m) => ({
    default: m.ModelDetailsView,
  }))
)

const LazyKeysAnalyticsView = lazy(() =>
  import('./components/analytics/keys-analytics-view').then((m) => ({
    default: m.KeysAnalyticsView,
  }))
)

const LazyCachingAnalyticsView = lazy(() =>
  import('./components/analytics/caching-analytics-view').then((m) => ({
    default: m.CachingAnalyticsView,
  }))
)

const LazyPerformanceAnalyticsView = lazy(() =>
  import('./components/analytics/performance-analytics-view').then((m) => ({
    default: m.PerformanceAnalyticsView,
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

function AnalyticsViewFallback() {
  return (
    <div className='space-y-4'>
      <div className='grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4'>
        {['a', 'b', 'c', 'd'].map((key) => (
          <div
            key={key}
            className='bg-card border-border rounded-xl border px-5 py-4'
          >
            <Skeleton className='h-3.5 w-20' />
            <Skeleton className='mt-2.5 h-7 w-24' />
            <Skeleton className='mt-2 h-3.5 w-32' />
          </div>
        ))}
      </div>
      <div className='bg-card border-border overflow-hidden rounded-xl border p-5'>
        <Skeleton className='h-80 w-full rounded-lg' />
      </div>
    </div>
  )
}

const SECTION_META: Record<DashboardSectionId, { titleKey: string }> = {
  overview: { titleKey: 'Overview' },
  models: { titleKey: 'Overview' },
  'model-details': { titleKey: 'Models' },
  keys: { titleKey: 'Keys & Groups' },
  caching: { titleKey: 'Caching' },
  flow: { titleKey: 'Flow' },
  performance: { titleKey: 'Performance' },
  users: { titleKey: 'Users' },
}

const QUOTA_DATA_SECTIONS = new Set<DashboardSectionId>([
  'models',
  'model-details',
  'caching',
])
const FLOW_SUMMARY_SECTIONS = new Set<DashboardSectionId>(['models', 'keys'])
const SHARED_FILTER_SECTIONS = new Set<DashboardSectionId>([
  'models',
  'model-details',
  'keys',
  'caching',
  'flow',
])

export function Dashboard() {
  const { t } = useTranslation()
  const params = route.useParams()
  const userRole = useAuthStore((state) => state.auth.user?.role)
  const isAdmin = Boolean(userRole && userRole >= ROLE.ADMIN)
  const activeSection = (params.section ??
    DASHBOARD_DEFAULT_SECTION) as DashboardSectionId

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

  const handleChartPreferencesChange = useCallback(
    (preferences: DashboardChartPreferences) => {
      setChartPreferences(preferences)
      setModelFilters(buildDefaultDashboardFilters(preferences))
      saveChartPreferences(preferences)
    },
    []
  )

  const timeRange = useMemo(
    () =>
      computeTimeRange(
        getDefaultDays(modelFilters.time_granularity),
        modelFilters.start_timestamp,
        modelFilters.end_timestamp
      ),
    [
      modelFilters.end_timestamp,
      modelFilters.start_timestamp,
      modelFilters.time_granularity,
    ]
  )

  const rangeDays = Math.max(
    1,
    (timeRange.end_timestamp - timeRange.start_timestamp) / 86_400
  )

  const queryParams = useMemo(
    () => buildQueryParams(timeRange, modelFilters),
    [timeRange, modelFilters]
  )

  const previousQueryParams = useMemo(() => {
    const span = Math.max(
      3600,
      timeRange.end_timestamp - timeRange.start_timestamp
    )
    return buildQueryParams(
      {
        start_timestamp: timeRange.start_timestamp - span,
        end_timestamp: timeRange.start_timestamp,
      },
      modelFilters
    )
  }, [timeRange, modelFilters])

  const quotaQuery = useQuery({
    queryKey: ['dashboard', 'analytics-quota', queryParams, isAdmin],
    queryFn: async () => {
      const res = await getUserQuotaDates(queryParams, isAdmin)
      return res?.data ?? []
    },
    enabled: QUOTA_DATA_SECTIONS.has(activeSection),
    staleTime: 60_000,
  })

  const previousQuotaQuery = useQuery({
    queryKey: [
      'dashboard',
      'analytics-quota-prev',
      previousQueryParams,
      isAdmin,
    ],
    queryFn: async () => {
      const res = await getUserQuotaDates(previousQueryParams, isAdmin)
      return res?.data ?? []
    },
    enabled: activeSection === 'models',
    staleTime: 60_000,
  })

  const flowSummaryQuery = useQuery({
    queryKey: ['dashboard', 'analytics-flow-summary', queryParams, isAdmin],
    queryFn: async () => {
      const res = await getFlowQuotaDates(queryParams, isAdmin)
      return res?.data ?? []
    },
    enabled: FLOW_SUMMARY_SECTIONS.has(activeSection),
    staleTime: 60_000,
  })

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

  let sectionActions: React.ReactNode = null
  if (SHARED_FILTER_SECTIONS.has(activeSection)) {
    sectionActions = (
      <>
        {quickRangeControl}
        {activeSection === 'flow' && (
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
        )}
        <ModelsFilter
          preferences={chartPreferences}
          currentFilters={modelFilters}
          onFilterChange={handleFilterChange}
          onReset={handleResetFilters}
          hasActiveIndicator={hasCustomFilter}
          titleKey={activeSection === 'flow' ? 'Flow Filters' : undefined}
          descriptionKey={
            activeSection === 'flow'
              ? 'Filter the traffic flow view by time range and user.'
              : undefined
          }
        />
        {(activeSection === 'models' || activeSection === 'model-details') && (
          <ModelsChartPreferences
            preferences={chartPreferences}
            onPreferencesChange={handleChartPreferencesChange}
          />
        )}
      </>
    )
  }

  if (activeSection === 'overview') {
    return <OverviewDashboard />
  }

  const meta = SECTION_META[activeSection] ?? SECTION_META.models
  const timeGranularity =
    modelFilters.time_granularity || DEFAULT_TIME_GRANULARITY

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t(meta.titleKey)}</SectionPageLayout.Title>
      {sectionActions != null && (
        <SectionPageLayout.Actions>{sectionActions}</SectionPageLayout.Actions>
      )}
      <SectionPageLayout.Content>
        <div className='pb-6'>
          {activeSection === 'models' && (
            <FadeIn>
              <Suspense fallback={<AnalyticsViewFallback />}>
                <LazyAnalyticsOverviewView
                  data={quotaQuery.data ?? []}
                  previousData={previousQuotaQuery.data ?? []}
                  flowData={flowSummaryQuery.data ?? []}
                  loading={quotaQuery.isLoading}
                  flowLoading={flowSummaryQuery.isLoading}
                  timeGranularity={timeGranularity}
                  rangeDays={rangeDays}
                />
              </Suspense>
            </FadeIn>
          )}

          {activeSection === 'model-details' && (
            <FadeIn>
              <Suspense fallback={<AnalyticsViewFallback />}>
                <LazyModelDetailsView
                  data={quotaQuery.data ?? []}
                  loading={quotaQuery.isLoading}
                  timeGranularity={timeGranularity}
                  defaultChartTab={chartPreferences.modelAnalyticsChart}
                />
              </Suspense>
            </FadeIn>
          )}

          {activeSection === 'keys' && (
            <FadeIn>
              <Suspense fallback={<AnalyticsViewFallback />}>
                <LazyKeysAnalyticsView
                  flowData={flowSummaryQuery.data ?? []}
                  loading={flowSummaryQuery.isLoading}
                />
              </Suspense>
            </FadeIn>
          )}

          {activeSection === 'caching' && (
            <FadeIn>
              <Suspense fallback={<AnalyticsViewFallback />}>
                <LazyCachingAnalyticsView
                  data={quotaQuery.data ?? []}
                  loading={quotaQuery.isLoading}
                  timeGranularity={timeGranularity}
                />
              </Suspense>
            </FadeIn>
          )}

          {activeSection === 'flow' && (
            <FadeIn>
              <Suspense fallback={<AnalyticsViewFallback />}>
                <LazyFlowCharts
                  filters={modelFilters}
                  sensitiveVisible={flowSensitiveVisible}
                />
              </Suspense>
            </FadeIn>
          )}

          {activeSection === 'performance' && (
            <FadeIn>
              <Suspense fallback={<AnalyticsViewFallback />}>
                <LazyPerformanceAnalyticsView />
              </Suspense>
            </FadeIn>
          )}

          {activeSection === 'users' && (
            <FadeIn>
              <Suspense fallback={<AnalyticsViewFallback />}>
                <LazyUserCharts
                  filters={userChartsFilters}
                  onFiltersChange={setUserChartsFilters}
                />
              </Suspense>
            </FadeIn>
          )}
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
