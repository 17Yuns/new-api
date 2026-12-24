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
import { Link } from '@tanstack/react-router'
import { Info } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { getUserQuotaDates } from '@/features/dashboard/api'
import { formatNumber, formatQuota } from '@/lib/format'
import { requireServerSuccess } from '@/lib/server-error-message'
import { computeTimeRange } from '@/lib/time'
import { useAuthStore } from '@/stores/auth-store'

interface SummaryCardsProps {
  hasApiKey?: boolean
}

function UsageRing(props: { ratio: number }) {
  const clamped = Math.min(1, Math.max(0, props.ratio))
  const radius = 14
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference * (1 - clamped)

  return (
    <svg
      viewBox='0 0 36 36'
      className='size-9 shrink-0 -rotate-90'
      aria-hidden='true'
    >
      <circle
        cx='18'
        cy='18'
        r={radius}
        fill='none'
        stroke='currentColor'
        strokeWidth='3.25'
        className='text-muted-foreground/20'
      />
      {clamped > 0 && (
        <circle
          cx='18'
          cy='18'
          r={radius}
          fill='none'
          stroke='currentColor'
          strokeWidth='3.25'
          strokeLinecap='round'
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className='text-chart-5'
        />
      )}
    </svg>
  )
}

export function SummaryCards(props: SummaryCardsProps) {
  const { t } = useTranslation()
  const user = useAuthStore((state) => state.auth.user)

  const summaryTimeRange = useMemo(() => computeTimeRange(1), [])
  const remainQuota = Number(user?.quota ?? 0)
  const usedQuota = Number(user?.used_quota ?? 0)
  const requestCount = Number(user?.request_count ?? 0)

  const usageTrendQuery = useQuery({
    queryKey: [
      'dashboard',
      'overview',
      'summary-sparklines',
      summaryTimeRange.start_timestamp,
      summaryTimeRange.end_timestamp,
    ],
    queryFn: async () =>
      requireServerSuccess(
        await getUserQuotaDates({
          start_timestamp: summaryTimeRange.start_timestamp,
          end_timestamp: summaryTimeRange.end_timestamp,
          default_time: 'hour',
        })
      ),
    staleTime: 60 * 1000,
  })

  const recentUsage = useMemo(
    () =>
      (usageTrendQuery.data?.data ?? []).reduce(
        (total, item) => total + (Number(item.quota) || 0),
        0
      ),
    [usageTrendQuery.data?.data]
  )

  const totalQuotaPool = remainQuota + usedQuota
  const usageRatio = totalQuotaPool > 0 ? usedQuota / totalQuotaPool : 0
  const loading = !user

  return (
    <div className='flex flex-col gap-3.5'>
      <div className='grid grid-cols-1 gap-3.5 md:grid-cols-3'>
        <div className='bg-card border-border flex min-h-[126px] flex-col justify-between rounded-xl border p-4 sm:p-5'>
          <div className='flex items-center gap-1.5 text-[13px] font-medium'>
            <span>{t('Credit remaining')}</span>
            <Info
              className='text-muted-foreground/70 size-3.5 shrink-0'
              aria-hidden='true'
            />
          </div>

          <div className='mt-2.5 flex items-center justify-between gap-3'>
            {loading ? (
              <Skeleton className='h-7 w-24' />
            ) : (
              <span className='text-[26px] leading-none font-semibold tracking-[-0.025em] tabular-nums'>
                {formatQuota(remainQuota)}
              </span>
            )}
            <Button
              variant='outline'
              size='sm'
              className='h-7.5 rounded-lg px-3 text-xs font-medium shadow-none'
              render={<Link to='/wallet' />}
            >
              {t('Add funds')}
            </Button>
          </div>

          <Link
            to='/wallet'
            className='text-muted-foreground hover:text-foreground mt-3.5 w-fit text-xs underline underline-offset-4 transition-colors'
          >
            {t('Manage wallet')}
          </Link>
        </div>

        <div className='bg-card border-border flex min-h-[126px] flex-col justify-between rounded-xl border p-4 sm:p-5'>
          <div className='text-[13px] font-medium'>{t('Total usage')}</div>

          <div className='mt-2.5 flex items-center justify-between gap-3'>
            {loading ? (
              <Skeleton className='h-7 w-24' />
            ) : (
              <span className='text-[26px] leading-none font-semibold tracking-[-0.025em] tabular-nums'>
                {formatQuota(usedQuota)}
              </span>
            )}
            <UsageRing ratio={usageRatio} />
          </div>

          <p className='text-muted-foreground mt-3.5 truncate text-xs tabular-nums'>
            {t('Last 24h usage')}: {formatQuota(recentUsage)}
          </p>
        </div>

        <div className='bg-card border-border flex min-h-[126px] flex-col justify-between rounded-xl border p-4 sm:p-5'>
          <div className='flex items-center justify-between gap-2'>
            <span className='flex items-center gap-1.5 text-[13px] font-medium'>
              <span>{t('Requests')}</span>
              <Info
                className='text-muted-foreground/70 size-3.5 shrink-0'
                aria-hidden='true'
              />
            </span>
            <span className='bg-muted text-muted-foreground rounded-md px-2 py-0.5 text-[11px] font-medium'>
              {props.hasApiKey ? t('Ready') : t('Not set up')}
            </span>
          </div>

          <div className='mt-2.5 flex items-center justify-between gap-3'>
            {loading ? (
              <Skeleton className='h-7 w-16' />
            ) : (
              <span className='text-[26px] leading-none font-semibold tracking-[-0.025em] tabular-nums'>
                {requestCount > 0 ? formatNumber(requestCount) : '—'}
              </span>
            )}
            <Button
              variant='outline'
              size='sm'
              className='h-7.5 rounded-lg px-3 text-xs font-medium shadow-none'
              render={<Link to={props.hasApiKey ? '/usage-logs' : '/keys'} />}
            >
              {props.hasApiKey ? t('View logs') : t('Set up')}
            </Button>
          </div>

          <p className='text-muted-foreground mt-3.5 truncate text-xs'>
            {t('Total API requests')}
          </p>
        </div>
      </div>

      <div className='bg-card border-border flex flex-wrap items-center justify-between gap-4 rounded-xl border px-4 py-4 sm:px-5'>
        <div className='min-w-0 flex-1'>
          <div className='flex items-center gap-1.5'>
            <h3 className='text-[13px] font-medium'>
              {t('Usage at a glance')}
            </h3>
            <Info
              className='text-muted-foreground/70 size-3.5 shrink-0'
              aria-hidden='true'
            />
          </div>
          <div className='mt-2 text-[22px] leading-none font-semibold tracking-[-0.02em] tabular-nums'>
            {recentUsage > 0 ? formatQuota(recentUsage) : '—'}
          </div>
          <p className='text-muted-foreground mt-2 text-xs'>
            {recentUsage > 0
              ? t('Monitor balance, usage, and request volume')
              : t('No activity in the last 24 hours')}
          </p>
        </div>

        <Button
          variant='outline'
          size='sm'
          className='h-8 rounded-lg px-3.5 text-xs font-medium shadow-none'
          render={<Link to='/playground' />}
        >
          {t('Try a prompt')}
        </Button>
      </div>
    </div>
  )
}
