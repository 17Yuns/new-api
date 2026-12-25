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
import { ArrowDownUp, ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { StatusBadge, type StatusBadgeProps } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { IconBadge } from '@/components/ui/icon-badge'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { getUserLogs } from '@/features/usage-logs/api'
import { LOG_TYPE_ENUM } from '@/features/usage-logs/constants'
import type { UsageLog } from '@/features/usage-logs/data/schema'
import {
  parseLogOther,
  renderAuditContent,
  renderLogContent,
} from '@/features/usage-logs/lib/format'
import { formatQuota, formatTimestampToDate } from '@/lib/format'
import {
  createServerError,
  translateServerText,
} from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

const PAGE_SIZE = 10

const FUNDING_TYPE_FILTERS = [
  { value: 'all', label: 'All Types' },
  { value: String(LOG_TYPE_ENUM.TOPUP), label: 'Top-up' },
  { value: String(LOG_TYPE_ENUM.SYSTEM), label: 'Bonus' },
  { value: String(LOG_TYPE_ENUM.REFUND), label: 'Refund' },
] as const

const FUNDING_BADGE_MAP: Record<
  number,
  { label: string; variant: StatusBadgeProps['variant'] }
> = {
  [LOG_TYPE_ENUM.TOPUP]: { label: 'Top-up', variant: 'cyan' },
  [LOG_TYPE_ENUM.SYSTEM]: { label: 'Bonus', variant: 'purple' },
  [LOG_TYPE_ENUM.REFUND]: { label: 'Refund', variant: 'blue' },
}

interface FundingFlowCardProps {
  refreshKey?: number
}

export function FundingFlowCard(props: FundingFlowCardProps) {
  const { t } = useTranslation()
  const userId = useAuthStore((state) => state.auth.user?.id)
  const [page, setPage] = useState(1)
  const [typeFilter, setTypeFilter] = useState<string>('all')

  const filterItems = useMemo(
    () =>
      FUNDING_TYPE_FILTERS.map((item) => ({
        value: item.value,
        label: t(item.label),
      })),
    [t]
  )

  const query = useQuery({
    queryKey: [
      'wallet-funding-flow',
      userId,
      typeFilter,
      page,
      props.refreshKey ?? 0,
    ],
    queryFn: async () => {
      const response = await getUserLogs({
        p: page,
        page_size: PAGE_SIZE,
        scope: 'billing',
        ...(typeFilter !== 'all' ? { type: Number(typeFilter) } : {}),
      })
      if (!response?.success) {
        throw createServerError(response, t('Failed to load logs'))
      }
      return {
        items: (response.data?.items ?? []) as UsageLog[],
        total: response.data?.total ?? 0,
      }
    },
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === userId &&
      previousQuery?.queryKey[2] === typeFilter
        ? previous
        : undefined,
  })

  const items = query.data?.items ?? []
  const total = query.data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  let bodyContent: ReactNode
  if (query.isError) {
    bodyContent = (
      <ErrorState
        title={t('Failed to load logs')}
        onRetry={() => void query.refetch()}
        className='min-h-0 py-8'
      />
    )
  } else if (query.isPending) {
    bodyContent = (
      <div className='space-y-2.5'>
        {['s1', 's2', 's3'].map((key) => (
          <Skeleton key={key} className='h-12 w-full rounded-lg' />
        ))}
      </div>
    )
  } else if (items.length === 0) {
    bodyContent = (
      <EmptyState
        title={t('No funding records yet')}
        description={t('Track your top-ups, rewards, and refunds')}
        className='py-8'
      />
    )
  } else {
    bodyContent = (
      <div className='space-y-3'>
        <div className='divide-border/60 divide-y rounded-lg border'>
          {items.map((item) => {
            const other = parseLogOther(item.other || '')
            const description =
              renderAuditContent(other, t) ??
              renderLogContent(other, t) ??
              translateServerText(t, item.content || '')
            const badge = FUNDING_BADGE_MAP[item.type] ?? {
              label: 'Other',
              variant: 'neutral' as const,
            }
            const refund = item.type === LOG_TYPE_ENUM.REFUND
            const walletCredit = refund && other?.billing_source === 'wallet'
            let refundSource = t('Unknown')
            if (walletCredit) refundSource = t('Wallet')
            if (other?.billing_source === 'subscription') {
              refundSource = t('Subscription')
            }
            const adjustment = other?.op?.action?.startsWith('user.quota_')
            return (
              <div
                key={`${item.id}-${item.request_id || item.created_at}`}
                className='flex flex-col gap-1.5 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4'
              >
                <div className='flex min-w-0 flex-1 items-start gap-2.5 sm:items-center'>
                  <StatusBadge
                    label={adjustment ? t('Balance') : t(badge.label)}
                    variant={badge.variant}
                    size='sm'
                    copyable={false}
                    className='shrink-0'
                  />
                  <div className='min-w-0 flex-1'>
                    <p className='text-foreground text-sm break-words'>
                      {description || t(badge.label)}
                    </p>
                    <p className='text-muted-foreground font-mono text-xs tabular-nums'>
                      {formatTimestampToDate(item.created_at, 'seconds')}
                    </p>
                  </div>
                </div>
                {item.quota ? (
                  <div className='shrink-0 sm:text-right'>
                    <span className='text-foreground font-mono text-sm font-medium tabular-nums'>
                      {walletCredit && item.quota > 0 ? '+' : ''}
                      {formatQuota(item.quota)}
                    </span>
                    {refund && (
                      <p className='text-muted-foreground text-xs'>
                        {refundSource}
                      </p>
                    )}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>

        {total > PAGE_SIZE ? (
          <div className='flex items-center justify-between gap-2 pt-1'>
            <span className='text-muted-foreground text-xs tabular-nums'>
              {t('{{count}} records', { count: total })}
            </span>
            <div className='flex items-center gap-1.5'>
              <Button
                variant='outline'
                size='icon-sm'
                aria-label={t('Previous page')}
                disabled={page <= 1 || query.isFetching}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className='size-4' />
              </Button>
              <span className='text-muted-foreground px-1.5 font-mono text-xs tabular-nums'>
                {page} / {totalPages}
              </span>
              <Button
                variant='outline'
                size='icon-sm'
                aria-label={t('Next page')}
                disabled={page >= totalPages || query.isFetching}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                <ChevronRight className='size-4' />
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <Card data-card-hover='false' className='py-0'>
      <CardHeader className='flex flex-col gap-3 border-b p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4'>
        <div className='flex min-w-0 items-center gap-2.5'>
          <IconBadge tone='chart-2'>
            <ArrowDownUp />
          </IconBadge>
          <div className='min-w-0'>
            <CardTitle className='text-base'>{t('Funding Flow')}</CardTitle>
            <CardDescription className='text-xs'>
              {t(
                'View your balance changes including top-ups, check-in rewards, and refunds'
              )}
            </CardDescription>
          </div>
        </div>
        <div className='w-full shrink-0 sm:w-40'>
          <Select
            items={filterItems}
            value={typeFilter}
            onValueChange={(value) => {
              setTypeFilter(value ?? 'all')
              setPage(1)
            }}
          >
            <SelectTrigger aria-label={t('Type')} className='h-8.5'>
              <SelectValue className='min-w-0'>
                <span className='truncate'>
                  {filterItems.find((item) => item.value === typeFilter)
                    ?.label ?? t('All Types')}
                </span>
              </SelectValue>
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              <SelectGroup>
                {FUNDING_TYPE_FILTERS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {t(item.label)}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      </CardHeader>

      <CardContent className='p-3 sm:p-4'>{bodyContent}</CardContent>
    </Card>
  )
}
