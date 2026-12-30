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
import type { ColumnDef } from '@tanstack/react-table'
import { KeyRound } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { Checkbox } from '@/components/ui/checkbox'
import { useMediaQuery } from '@/hooks'
import { toIntlLocale } from '@/i18n/languages'
import { getUserGroups } from '@/lib/api'
import { getCurrencyDisplay } from '@/lib/currency'
import { requireServerSuccess } from '@/lib/server-error-message'
import { cn } from '@/lib/utils'
import { useSystemConfigStore } from '@/stores/system-config-store'

import {
  API_KEY_STATUS,
  API_KEY_STATUSES,
  INLINE_KEY_QUERY_OPTIONS,
} from '../constants'
import type { ApiKey } from '../types'
import { ApiKeyGroupCell } from './api-key-group-cell'
import { ApiKeyQuotaCell } from './api-key-quota-cell'
import {
  ApiKeyActivityCell,
  ApiKeyTimestampCell,
} from './api-key-timestamp-cell'
import {
  ApiKeyCell,
  IpRestrictionsCell,
  ModelLimitsCell,
} from './api-keys-cells'
import { DataTableRowActions } from './data-table-row-actions'

const EMPTY_GROUP_META: {
  ratios: Record<string, number | string>
  icons: Record<string, string>
} = { ratios: {}, icons: {} }

const STATUS_PILL_STYLES: Record<number, { pill: string; dot: string }> = {
  [API_KEY_STATUS.ENABLED]: {
    pill: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
    dot: 'bg-emerald-500',
  },
  [API_KEY_STATUS.DISABLED]: {
    pill: 'border-border/80 bg-muted/70 text-muted-foreground',
    dot: 'bg-muted-foreground/60',
  },
  [API_KEY_STATUS.EXPIRED]: {
    pill: 'border-destructive/20 bg-destructive/10 text-destructive',
    dot: 'bg-destructive',
  },
  [API_KEY_STATUS.EXHAUSTED]: {
    pill: 'border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-400',
    dot: 'bg-amber-500',
  },
}

export function getApiKeyStatuses(key: ApiKey, now: number) {
  const statuses = new Set([key.status])
  if (key.expired_time !== -1 && key.expired_time * 1000 <= now) {
    statuses.add(API_KEY_STATUS.EXPIRED)
  }
  if (!key.unlimited_quota && key.remain_quota <= 0) {
    statuses.add(API_KEY_STATUS.EXHAUSTED)
  }
  return [...statuses]
}

export function getApiKeyDisplayStatus(key: ApiKey, now: number) {
  const statuses = getApiKeyStatuses(key, now)
  return (
    statuses.find((status) => status !== API_KEY_STATUS.ENABLED) ?? key.status
  )
}

function useGroupMeta() {
  const { data } = useQuery({
    ...INLINE_KEY_QUERY_OPTIONS,
    queryKey: ['user-groups'],
    queryFn: async () => requireServerSuccess(await getUserGroups()),
    staleTime: 0,
    select: (res) => {
      if (!res.success || !res.data) return EMPTY_GROUP_META
      const ratios: Record<string, number | string> = {}
      const icons: Record<string, string> = {}
      for (const [group, info] of Object.entries(res.data)) {
        if (!info) continue
        if (typeof info.ratio === 'number' || typeof info.ratio === 'string') {
          ratios[group] = info.ratio
        }
        if (typeof info.icon === 'string' && info.icon.trim()) {
          icons[group] = info.icon.trim()
        }
      }
      return { ratios, icons }
    },
  })

  return data ?? EMPTY_GROUP_META
}

export function useApiKeysColumns(now: number): ColumnDef<ApiKey>[] {
  const { t, i18n } = useTranslation()
  useSystemConfigStore((state) => state.config.currency)
  const { meta: currency } = getCurrencyDisplay()
  const quotaHeader =
    currency.kind === 'tokens' ? `${t('Quota')} (${t('Tokens')})` : t('Quota')
  const groupMeta = useGroupMeta()
  const shouldReduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const justNowLabel = t('Just now')
  return useMemo<ColumnDef<ApiKey>[]>(
    () => [
      {
        id: 'select',
        header: ({ table }) => (
          <Checkbox
            checked={table.getIsAllPageRowsSelected()}
            indeterminate={table.getIsSomePageRowsSelected()}
            onCheckedChange={(value) =>
              table.toggleAllPageRowsSelected(!!value)
            }
            aria-label={t('Select all')}
            className='translate-y-[2px]'
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            checked={row.getIsSelected()}
            onCheckedChange={(value) => row.toggleSelected(!!value)}
            aria-label={t('Select row')}
            className='translate-y-[2px]'
          />
        ),
        enableSorting: false,
        enableHiding: false,
        size: 36,
      },
      {
        accessorKey: 'name',
        header: t('Name'),
        cell: ({ row }) => {
          const isActive =
            getApiKeyDisplayStatus(row.original, now) === API_KEY_STATUS.ENABLED
          return (
            <div className='flex min-w-0 items-center gap-2.5'>
              <span
                className={cn(
                  'flex size-7 shrink-0 items-center justify-center rounded-lg border',
                  isActive
                    ? 'border-chart-1/20 bg-chart-1/10 text-chart-1'
                    : 'border-border/60 bg-muted/60 text-muted-foreground'
                )}
                aria-hidden='true'
              >
                <KeyRound className='size-3.5' />
              </span>
              <span className='text-foreground truncate text-[13.5px] font-medium'>
                {row.getValue('name')}
              </span>
            </div>
          )
        },
        size: 195,
        meta: { mobileTitle: true },
      },
      {
        accessorKey: 'status',
        header: t('Status'),
        cell: ({ row }) => {
          const statusValue = getApiKeyDisplayStatus(row.original, now)
          const statusConfig = API_KEY_STATUSES[statusValue]
          if (!statusConfig) return null
          const style =
            STATUS_PILL_STYLES[statusValue] ??
            STATUS_PILL_STYLES[API_KEY_STATUS.DISABLED]
          return (
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
                style.pill
              )}
            >
              <span
                className={cn('size-1.5 shrink-0 rounded-full', style.dot)}
                aria-hidden='true'
              />
              {t(statusConfig.label)}
            </span>
          )
        },
        getUniqueValues: (key) => getApiKeyStatuses(key, now),
        filterFn: (row, _id, value) =>
          getApiKeyStatuses(row.original, now).some((status) =>
            value.includes(String(status))
          ),
        size: 105,
        meta: { mobileBadge: true },
      },
      {
        id: 'key',
        accessorKey: 'key',
        header: t('API Key'),
        cell: ({ row }) => <ApiKeyCell apiKey={row.original} />,
        enableSorting: false,
        size: 215,
      },
      {
        id: 'quota',
        accessorKey: 'remain_quota',
        header: quotaHeader,
        cell: ({ row }) => <ApiKeyQuotaCell apiKey={row.original} now={now} />,
        size: 195,
        minSize: 185,
      },
      {
        accessorKey: 'group',
        header: t('Group'),
        cell: ({ row }) => {
          const apiKey = row.original
          const group = row.getValue('group') as string
          return (
            <ApiKeyGroupCell
              group={group}
              ratio={groupMeta.ratios[group]}
              icon={groupMeta.icons[group]}
              crossGroupRetry={apiKey.cross_group_retry}
              shouldReduceMotion={shouldReduceMotion}
            />
          )
        },
        size: 170,
        meta: { mobileHidden: true },
      },
      {
        id: 'model_limits',
        accessorKey: 'model_limits',
        header: t('Models'),
        cell: ({ row }) => <ModelLimitsCell apiKey={row.original} />,
        enableSorting: false,
        size: 130,
        meta: { mobileHidden: true },
      },
      {
        id: 'allow_ips',
        accessorKey: 'allow_ips',
        header: t('IP Restriction'),
        cell: ({ row }) => <IpRestrictionsCell apiKey={row.original} />,
        enableSorting: false,
        size: 120,
        meta: { mobileHidden: true },
      },
      {
        id: 'activity_time',
        accessorKey: 'created_time',
        header: t('Time'),
        cell: ({ row }) => (
          <ApiKeyActivityCell apiKey={row.original} now={now} />
        ),
        size: 185,
        meta: { mobileHidden: true },
      },
      {
        accessorKey: 'expired_time',
        header: t('Expires'),
        cell: ({ row }) => {
          const expiredTime = row.getValue('expired_time') as number
          if (expiredTime === -1) {
            return (
              <span className='text-muted-foreground/55 text-xs'>
                {t('Never')}
              </span>
            )
          }
          return (
            <ApiKeyTimestampCell
              timestamp={expiredTime}
              now={now}
              locale={locale}
              justNowLabel={justNowLabel}
              className={
                expiredTime * 1000 <= now
                  ? 'text-destructive font-medium'
                  : 'text-muted-foreground'
              }
            />
          )
        },
        size: 120,
        meta: { mobileHidden: true },
      },
      {
        id: 'actions',
        header: () => t('Actions'),
        cell: ({ row }) => <DataTableRowActions row={row} />,
        meta: { pinned: 'right' as const },
      },
    ],
    [t, quotaHeader, now, groupMeta, shouldReduceMotion, locale, justNowLabel]
  )
}
