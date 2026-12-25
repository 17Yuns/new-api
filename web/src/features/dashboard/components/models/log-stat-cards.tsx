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
import { Coins, Database, Hash, Layers } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { getUserQuotaDates } from '@/features/dashboard/api'
import {
  buildQueryParams,
  calculateDashboardStats,
  getDefaultDays,
  safeDivide,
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

const MAX_INLINE_STAT_CHARS = 8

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
  const { t, i18n } = useTranslation()
  const user = useAuthStore((state) => state.auth.user)
  const isAdmin = !!(user?.role && user.role >= 10)
  const [stats, setStats] = useState<ReturnType<
    typeof calculateDashboardStats
  > | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [timeRangeMinutes, setTimeRangeMinutes] = useState(1)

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
    const timeDiff = Math.max(
      1,
      (timeRange.end_timestamp - timeRange.start_timestamp) / 60
    )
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

  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const totalQuota = stats?.totalQuota ?? 0
  const totalCount = stats?.totalCount ?? 0
  const totalTokens = stats?.totalTokens ?? 0
  const cacheRead = stats?.totalCacheReadTokens ?? 0
  const cacheWrite = stats?.totalCacheCreationTokens ?? 0
  const avgRpm = safeDivide(totalCount, timeRangeMinutes)
  const avgTpm = safeDivide(totalTokens, timeRangeMinutes)
  const cacheHitPct =
    totalTokens > 0 ? Math.min(100, (cacheRead / totalTokens) * 100) : 0

  const quotaDisplay = formatQuota(totalQuota)
  const countFmt = formatStatNumber(totalCount, locale)
  const tokensFmt = formatStatNumber(totalTokens, locale)
  const cacheReadFmt = formatStatNumber(cacheRead, locale)
  const cacheWriteFmt = formatStatNumber(cacheWrite, locale)
  const rpmDisplay =
    avgRpm >= 10 ? formatNumber(Math.round(avgRpm), locale) : avgRpm.toFixed(2)
  const tpmFmt = formatStatNumber(Math.round(avgTpm), locale)

  const cards = [
    {
      key: 'quota',
      title: t('Total Quota'),
      icon: Coins,
      value: quotaDisplay,
      fullValue: quotaDisplay,
      footer: (
        <span className='text-muted-foreground text-xs'>
          {t('Statistical quota')}
        </span>
      ),
    },
    {
      key: 'count',
      title: t('Total Count'),
      icon: Hash,
      value: countFmt.displayValue,
      fullValue: countFmt.fullValue,
      footer: (
        <span className='text-muted-foreground inline-flex items-center gap-1.5 text-xs tabular-nums'>
          <span>{t('Average RPM')}</span>
          <span className='text-foreground/85 font-mono font-medium'>
            {rpmDisplay}
          </span>
        </span>
      ),
    },
    {
      key: 'tokens',
      title: t('Total Tokens'),
      icon: Layers,
      value: tokensFmt.displayValue,
      fullValue: tokensFmt.fullValue,
      footer: (
        <span className='text-muted-foreground inline-flex items-center gap-1.5 text-xs tabular-nums'>
          <span>{t('Average TPM')}</span>
          <span
            className='text-foreground/85 font-mono font-medium'
            title={tpmFmt.fullValue}
          >
            {tpmFmt.displayValue}
          </span>
        </span>
      ),
    },
    {
      key: 'cache',
      title: t('Prompt Caching'),
      icon: Database,
      value: `${cacheHitPct.toFixed(1)}%`,
      fullValue: `${t('Cache Read')}: ${cacheReadFmt.fullValue} · ${t('Cache Write')}: ${cacheWriteFmt.fullValue}`,
      footer: (
        <span className='text-muted-foreground flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs tabular-nums'>
          <span title={cacheReadFmt.fullValue}>
            {t('Cache Read')}{' '}
            <strong className='text-foreground/85 font-mono font-medium'>
              {cacheReadFmt.displayValue}
            </strong>
          </span>
          <span className='text-border' aria-hidden='true'>
            ·
          </span>
          <span title={cacheWriteFmt.fullValue}>
            {t('Cache Write')}{' '}
            <strong className='text-foreground/85 font-mono font-medium'>
              {cacheWriteFmt.displayValue}
            </strong>
          </span>
        </span>
      ),
    },
  ]

  return (
    <div className='grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4'>
      {cards.map((card) => {
        const Icon = card.icon
        return (
          <div
            key={card.key}
            role='group'
            aria-label={card.title}
            aria-busy={loading}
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
              <div className='mt-2.5 space-y-2'>
                <Skeleton className='h-7 w-24' />
                <Skeleton className='h-3.5 w-32' />
              </div>
            ) : (
              <>
                <div
                  className='text-foreground mt-2 truncate font-mono text-[24px] leading-tight font-semibold tracking-[-0.02em] tabular-nums sm:text-[26px]'
                  title={error ? undefined : card.fullValue}
                >
                  {error ? '--' : card.value}
                </div>
                <div className='mt-2 truncate'>
                  {error ? (
                    <span className='text-muted-foreground/50 text-xs'>--</span>
                  ) : (
                    card.footer
                  )}
                </div>
              </>
            )}
          </div>
        )
      })}
    </div>
  )
}
