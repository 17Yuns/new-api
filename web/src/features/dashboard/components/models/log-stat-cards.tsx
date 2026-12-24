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
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { getUserQuotaDates } from '@/features/dashboard/api'
import { useModelStatCardsConfig } from '@/features/dashboard/hooks/use-dashboard-config'
import {
  buildQueryParams,
  calculateDashboardStats,
  getDefaultDays,
} from '@/features/dashboard/lib'
import type {
  QuotaDataItem,
  DashboardFilters,
} from '@/features/dashboard/types'
import { toIntlLocale } from '@/i18n/languages'
import { formatCompactNumber, formatNumber, formatQuota } from '@/lib/format'
import { computeTimeRange } from '@/lib/time'
import { useAuthStore } from '@/stores/auth-store'

interface LogStatCardsProps {
  filters?: DashboardFilters
  onDataUpdate?: (data: QuotaDataItem[], loading: boolean) => void
}

const MAX_INLINE_STAT_CHARS = 9
const PRIMARY_STAT_ORDER = ['quota', 'count', 'tokens'] as const

function formatStatNumber(value: number, locale: Intl.LocalesArgument) {
  const fullValue = formatNumber(value, locale)
  const displayValue =
    fullValue.length > MAX_INLINE_STAT_CHARS
      ? formatCompactNumber(value, locale)
      : fullValue

  return {
    displayValue,
    fullValue,
  }
}

export function LogStatCards(props: LogStatCardsProps) {
  const { i18n } = useTranslation()
  const statCardsConfig = useModelStatCardsConfig()
  const user = useAuthStore((state) => state.auth.user)
  const isAdmin = !!(user?.role && user.role >= 10)
  const [stats, setStats] = useState<ReturnType<
    typeof calculateDashboardStats
  > | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const [timeRangeMinutes, setTimeRangeMinutes] = useState(0)

  const { filters, onDataUpdate } = props

  useEffect(() => {
    const abortController = new AbortController()
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true)

    setError(false)
    onDataUpdate?.([], true)

    const timeRange = computeTimeRange(
      getDefaultDays(filters?.time_granularity),
      filters?.start_timestamp,
      filters?.end_timestamp
    )
    const timeDiff = (timeRange.end_timestamp - timeRange.start_timestamp) / 60
    setTimeRangeMinutes(timeDiff)

    void getUserQuotaDates(buildQueryParams(timeRange, filters), isAdmin)
      .then((res) => {
        if (abortController.signal.aborted) return
        const data = res?.data || []
        setStats(calculateDashboardStats(data))
        onDataUpdate?.(data, false)
      })
      .catch(() => {
        if (abortController.signal.aborted) return
        setStats(null)
        setError(true)
        onDataUpdate?.([], false)
      })
      .finally(() => {
        if (!abortController.signal.aborted) {
          setLoading(false)
        }
      })

    return () => {
      abortController.abort()
    }
  }, [filters, isAdmin, onDataUpdate])

  const adaptedStats = {
    rpm: stats?.totalCount ?? 0,
    quota: stats?.totalQuota ?? 0,
    tpm: stats?.totalTokens ?? 0,
    cacheRead: stats?.totalCacheReadTokens ?? 0,
    cacheCreation: stats?.totalCacheCreationTokens ?? 0,
  }

  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const itemsByKey = new Map(
    statCardsConfig.map((config) => {
      const rawValue = config.getValue(adaptedStats, timeRangeMinutes)
      const formatted =
        config.key === 'quota'
          ? {
              displayValue: formatQuota(rawValue),
              fullValue: formatQuota(rawValue),
            }
          : formatStatNumber(rawValue, locale)

      return [
        config.key,
        {
          key: config.key,
          title: config.title,
          value: formatted.displayValue,
          fullValue: formatted.fullValue,
          desc: config.description,
          icon: config.icon,
        },
      ] as const
    })
  )

  const primaryItems = PRIMARY_STAT_ORDER.map((key) =>
    itemsByKey.get(key)
  ).filter((item): item is NonNullable<typeof item> => Boolean(item))

  const secondaryItems = statCardsConfig
    .filter(
      (config) =>
        !(PRIMARY_STAT_ORDER as readonly string[]).includes(config.key)
    )
    .map((config) => itemsByKey.get(config.key))
    .filter((item): item is NonNullable<typeof item> => Boolean(item))

  return (
    <div className='space-y-3'>
      <div className='grid gap-3.5 md:grid-cols-3'>
        {primaryItems.map((it) => {
          const Icon = it.icon
          return (
            <div
              key={it.key}
              role='group'
              aria-label={it.title}
              aria-busy={loading}
              className='bg-card border-border flex min-w-0 flex-col justify-between rounded-xl border p-5'
            >
              <div className='flex items-center justify-between gap-2'>
                <span className='text-muted-foreground truncate text-[13px] font-medium'>
                  {it.title}
                </span>
                <Icon
                  className='text-muted-foreground/70 size-4 shrink-0 stroke-[1.6]'
                  aria-hidden='true'
                />
              </div>

              {loading ? (
                <div className='mt-3 space-y-2'>
                  <Skeleton className='h-8 w-28' />
                  <Skeleton className='h-3.5 w-32' />
                </div>
              ) : (
                <>
                  <div
                    className='text-foreground mt-2.5 truncate font-mono text-[26px] leading-tight font-semibold tracking-[-0.02em] tabular-nums sm:text-[28px]'
                    title={error ? undefined : it.fullValue}
                  >
                    {error ? '--' : it.value}
                  </div>
                  <div className='text-muted-foreground/80 mt-2 truncate text-xs'>
                    {it.desc}
                  </div>
                </>
              )}
            </div>
          )
        })}
      </div>

      <div className='bg-card border-border divide-border grid grid-cols-2 divide-y overflow-hidden rounded-xl border lg:grid-cols-4 lg:divide-x lg:divide-y-0'>
        {secondaryItems.map((it) => {
          const Icon = it.icon
          return (
            <div
              key={it.key}
              role='group'
              aria-label={it.title}
              aria-busy={loading}
              className='min-w-0 px-4 py-3.5 sm:px-5'
            >
              <div className='flex min-w-0 items-center gap-1.5'>
                <Icon
                  className='text-muted-foreground/70 size-3.5 shrink-0 stroke-[1.6]'
                  aria-hidden='true'
                />
                <span
                  className='text-muted-foreground truncate text-xs font-medium'
                  title={it.title}
                >
                  {it.title}
                </span>
              </div>

              {loading ? (
                <Skeleton className='mt-2 h-6 w-20' />
              ) : (
                <div className='mt-1.5 flex items-baseline justify-between gap-2'>
                  <span
                    className='text-foreground truncate font-mono text-lg font-semibold tracking-[-0.015em] tabular-nums'
                    title={error ? undefined : it.fullValue}
                  >
                    {error ? '--' : it.value}
                  </span>
                  <span className='text-muted-foreground/70 hidden truncate text-[11px] xl:inline'>
                    {it.desc}
                  </span>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
