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
import {
  flexRender,
  type Row,
  type Table as TanstackTable,
} from '@tanstack/react-table'
import {
  CheckCircle2,
  CircleSlash,
  Database,
  KeyRound,
  Plus,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  DISABLED_ROW_DESKTOP,
  DISABLED_ROW_MOBILE,
  DATA_TABLE_VIEW_MODES,
  DataTablePage,
  DataTablePagination,
  DataTableToolbar,
  DataTableViewModeToggle,
  useDataTable,
  useDataTableViewMode,
  useDebouncedColumnFilter,
} from '@/components/data-table'
import { ErrorState } from '@/components/error-state'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useTableUrlState } from '@/hooks/use-table-url-state'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'
import {
  createServerError,
  getServerErrorMessage,
} from '@/lib/server-error-message'
import { cn } from '@/lib/utils'

import { getApiKeys, searchApiKeys } from '../api'
import {
  API_KEY_STATUS,
  API_KEY_STATUS_OPTIONS,
  API_KEY_STATUSES,
  ERROR_MESSAGES,
  INLINE_KEY_QUERY_OPTIONS,
} from '../constants'
import { apiKeySchema, type ApiKey } from '../types'
import { ApiKeyQuotaCell } from './api-key-quota-cell'
import { ApiKeyActivityCell } from './api-key-timestamp-cell'
import {
  ApiKeyCell,
  ModelLimitsCell,
  IpRestrictionsCell,
} from './api-keys-cells'
import { getApiKeyDisplayStatus, useApiKeysColumns } from './api-keys-columns'
import { useApiKeys } from './api-keys-provider'
import { DataTableBulkActions } from './data-table-bulk-actions'
import { DataTableRowActions } from './data-table-row-actions'

const route = getRouteApi('/_authenticated/keys/')
const API_KEYS_COLUMN_VISIBILITY_STORAGE_KEY = 'api-keys:column-visibility'
const API_KEYS_VIEW_MODE_STORAGE_KEY = 'api-keys:view-mode'
const API_KEYS_MOBILE_SKELETON_IDS = Array.from(
  { length: 5 },
  (_, index) => `api-key-mobile-skeleton-${index + 1}`
)

function isDisabledApiKeyRow(apiKey: ApiKey, now: number) {
  return getApiKeyDisplayStatus(apiKey, now) !== API_KEY_STATUS.ENABLED
}

function ApiKeyDesktopCard(props: { row: Row<ApiKey>; now: number }) {
  const { t } = useTranslation()
  const apiKey = props.row.original
  const statusConfig =
    API_KEY_STATUSES[getApiKeyDisplayStatus(apiKey, props.now)]
  const groupCell = props.row
    .getAllCells()
    .find((cell) => cell.column.id === 'group')
  const expiryCell = props.row
    .getAllCells()
    .find((cell) => cell.column.id === 'expired_time')

  return (
    <div
      className={cn(
        'bg-card border-border flex h-full min-w-0 flex-col justify-between gap-3 rounded-xl border p-4 transition-colors hover:border-foreground/20',
        isDisabledApiKeyRow(apiKey, props.now) && DISABLED_ROW_MOBILE
      )}
    >
      <div className='space-y-3'>
        <div className='flex items-start justify-between gap-2.5'>
          <div className='flex min-w-0 items-center gap-2.5'>
            <Checkbox
              checked={props.row.getIsSelected()}
              onCheckedChange={(value) => props.row.toggleSelected(!!value)}
              aria-label={t('Select row')}
            />
            <div className='min-w-0'>
              <div className='text-foreground truncate text-sm font-semibold'>
                {apiKey.name}
              </div>
              {statusConfig && (
                <StatusBadge
                  label={t(statusConfig.label)}
                  variant={statusConfig.variant}
                  copyable={false}
                  className='mt-0.5 -ml-1.5 text-xs font-normal'
                />
              )}
            </div>
          </div>
          <DataTableRowActions row={props.row} />
        </div>

        <ApiKeyCell apiKey={apiKey} />

        <div className='bg-muted/30 border-border/60 rounded-lg border px-3 py-2.5'>
          <ApiKeyQuotaCell apiKey={apiKey} now={props.now} variant='card' />
        </div>

        <div className='flex flex-wrap items-center justify-between gap-2 text-xs'>
          <div className='min-w-0'>
            {groupCell &&
              flexRender(
                groupCell.column.columnDef.cell,
                groupCell.getContext()
              )}
          </div>
          <div className='flex flex-wrap items-center gap-3'>
            <ModelLimitsCell apiKey={apiKey} detailsTrigger='click' />
            <IpRestrictionsCell apiKey={apiKey} detailsTrigger='click' />
          </div>
        </div>
      </div>

      <div className='border-border/70 grid grid-cols-3 items-start gap-2 border-t pt-2.5 text-xs'>
        <div className='col-span-2 min-w-0'>
          <ApiKeyActivityCell
            apiKey={apiKey}
            now={props.now}
            layout='columns'
          />
        </div>
        <div className='min-w-0 space-y-0.5 text-right [&_[data-slot=status-badge]]:text-xs [&_[data-slot=status-badge]]:font-normal'>
          <div className='text-muted-foreground'>{t('Expires')}</div>
          {expiryCell &&
            flexRender(
              expiryCell.column.columnDef.cell,
              expiryCell.getContext()
            )}
        </div>
      </div>
    </div>
  )
}

function ApiKeysMobileSkeleton() {
  return (
    <div className='min-w-0 space-y-3'>
      {API_KEYS_MOBILE_SKELETON_IDS.map((id) => (
        <div
          key={id}
          className='border-border/60 bg-card space-y-2 rounded-xl border p-3.5'
        >
          <div className='flex items-center justify-between'>
            <Skeleton className='h-4 w-32' />
            <Skeleton className='h-5 w-16 rounded-md' />
          </div>
          <div className='flex items-center justify-between gap-3'>
            <Skeleton className='h-7 w-44' />
            <Skeleton className='h-8 w-16' />
          </div>
          <Skeleton className='h-3 w-28' />
        </div>
      ))}
    </div>
  )
}

function ApiKeysMobileList({
  table,
  isLoading,
  now,
}: {
  table: TanstackTable<ApiKey>
  isLoading: boolean
  now: number
}) {
  const { t } = useTranslation()
  const rows = table.getRowModel().rows

  if (isLoading) return <ApiKeysMobileSkeleton />

  if (!rows.length) {
    return (
      <div className='rounded-lg border p-8'>
        <Empty className='border-none p-0'>
          <EmptyHeader>
            <EmptyMedia variant='icon'>
              <Database className='size-6' />
            </EmptyMedia>
            <EmptyTitle>{t('No API Keys Found')}</EmptyTitle>
            <EmptyDescription>
              {t(
                'No API keys available. Create your first API key to get started.'
              )}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    )
  }

  return (
    <div className='min-w-0 space-y-3'>
      {rows.map((row) => {
        const apiKey = row.original
        const statusConfig =
          API_KEY_STATUSES[getApiKeyDisplayStatus(apiKey, now)]
        const groupCell = row
          .getAllCells()
          .find((cell) => cell.column.id === 'group')
        const expiryCell = row
          .getAllCells()
          .find((cell) => cell.column.id === 'expired_time')

        return (
          <div
            key={row.id}
            className={cn(
              'border-border/60 bg-card min-w-0 space-y-2 rounded-xl border p-3.5 text-xs leading-4',
              isDisabledApiKeyRow(apiKey, now) && DISABLED_ROW_MOBILE
            )}
          >
            <div className='flex items-start justify-between gap-3'>
              <div className='min-w-0'>
                <div className='text-sm leading-5 font-semibold break-words'>
                  {apiKey.name}
                </div>
              </div>
              {statusConfig && (
                <StatusBadge
                  label={t(statusConfig.label)}
                  variant={statusConfig.variant}
                  copyable={false}
                  className='shrink-0 px-0 text-xs font-normal'
                />
              )}
            </div>

            <div className='flex min-w-0 items-center justify-between gap-2'>
              <div className='min-w-0 flex-1 [&_button:first-child]:max-w-full [&_button:first-child]:truncate [&_button:first-child]:px-0'>
                <ApiKeyCell apiKey={apiKey} />
              </div>
              <DataTableRowActions row={row} />
            </div>

            <div className='min-w-0 space-y-3 py-1'>
              <div className='min-w-0'>
                {groupCell &&
                  flexRender(
                    groupCell.column.columnDef.cell,
                    groupCell.getContext()
                  )}
              </div>
              <ApiKeyQuotaCell apiKey={apiKey} now={now} variant='card' />
            </div>

            <div className='flex flex-wrap items-center gap-x-5 gap-y-1'>
              <ModelLimitsCell apiKey={apiKey} detailsTrigger='click' />
              <IpRestrictionsCell apiKey={apiKey} detailsTrigger='click' />
            </div>

            <div className='grid grid-cols-3 items-start gap-3 border-t pt-2'>
              <div className='col-span-2 min-w-0'>
                <ApiKeyActivityCell
                  apiKey={apiKey}
                  now={now}
                  layout='columns'
                />
              </div>
              <div className='min-w-0 space-y-1 [&_[data-slot=status-badge]]:text-xs [&_[data-slot=status-badge]]:font-normal'>
                <div className='text-muted-foreground'>{t('Expires')}</div>
                {expiryCell &&
                  flexRender(
                    expiryCell.column.columnDef.cell,
                    expiryCell.getContext()
                  )}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function ApiKeysTable() {
  const { t, i18n } = useTranslation()
  const { refreshTrigger, setOpen } = useApiKeys()
  const [now, setNow] = useState(() => Date.now())
  const [viewMode, setViewMode] = useDataTableViewMode({
    storageKey: API_KEYS_VIEW_MODE_STORAGE_KEY,
    defaultMode: DATA_TABLE_VIEW_MODES.TABLE,
  })
  const columns = useApiKeysColumns(now)
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setNow(Date.now())
    }, 30_000)

    return () => window.clearInterval(intervalId)
  }, [])

  const {
    globalFilter,
    onGlobalFilterChange,
    columnFilters,
    onColumnFiltersChange,
    pagination,
    onPaginationChange,
    ensurePageInRange,
  } = useTableUrlState({
    search: route.useSearch(),
    navigate: route.useNavigate(),
    pagination: { defaultPage: 1, defaultPageSize: 20 },
    globalFilter: { enabled: true, key: 'filter' },
    columnFilters: [
      { columnId: 'status', searchKey: 'status', type: 'array' },
      { columnId: '_tokenSearch', searchKey: 'token', type: 'string' },
    ],
  })

  const {
    value: tokenFilter,
    inputValue: tokenFilterInput,
    setInputValue: setTokenFilterInput,
  } = useDebouncedColumnFilter({
    columnFilters,
    columnId: '_tokenSearch',
    onColumnFiltersChange,
  })
  const selectedStatus = columnFilters.find(
    (filter) => filter.id === 'status'
  )?.value
  const status = Array.isArray(selectedStatus)
    ? (selectedStatus[0] as string | undefined)
    : undefined
  const shouldSearch = Boolean(
    globalFilter?.trim() || tokenFilter.trim() || status
  )

  // Fetch data with React Query
  // eslint-disable-next-line @tanstack/query/exhaustive-deps
  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    ...INLINE_KEY_QUERY_OPTIONS,
    queryKey: [
      'keys',
      pagination.pageIndex + 1,
      pagination.pageSize,
      globalFilter,
      tokenFilter,
      status,
      refreshTrigger,
    ],
    queryFn: async () => {
      const result = shouldSearch
        ? await searchApiKeys({
            keyword: globalFilter,
            token: tokenFilter,
            status,
            p: pagination.pageIndex + 1,
            size: pagination.pageSize,
          })
        : await getApiKeys({
            p: pagination.pageIndex + 1,
            size: pagination.pageSize,
          })

      if (!result.success) {
        throw createServerError(
          result,
          t(
            shouldSearch
              ? ERROR_MESSAGES.SEARCH_FAILED
              : ERROR_MESSAGES.LOAD_FAILED
          )
        )
      }

      const items = apiKeySchema.array().safeParse(result.data?.items)
      const total = result.data?.total
      if (
        !items.success ||
        typeof total !== 'number' ||
        !Number.isSafeInteger(total) ||
        total < 0
      ) {
        throw new Error(t(ERROR_MESSAGES.UNEXPECTED))
      }
      return { items: items.data, total }
    },
    placeholderData: (previousData) => previousData,
  })

  const errorTitle = t(
    shouldSearch ? ERROR_MESSAGES.SEARCH_FAILED : ERROR_MESSAGES.LOAD_FAILED
  )
  const detail = error?.cause ? getServerErrorMessage(error.cause, '') : ''
  const apiKeys = data?.items || []
  const totalCount = data?.total || 0
  const activeKeyCount = apiKeys.filter(
    (item) => !isDisabledApiKeyRow(item, now)
  ).length
  const inactiveKeyCount = apiKeys.length - activeKeyCount
  const activeRate =
    apiKeys.length > 0 ? Math.round((activeKeyCount / apiKeys.length) * 100) : 0

  const summaryCards = [
    {
      key: 'total',
      title: t('Total Keys'),
      icon: KeyRound,
      value: formatNumber(totalCount, locale),
      caption: t('API keys under your account'),
      dotClass: 'bg-sky-500',
      cardClass:
        'border-sky-500/20 bg-gradient-to-br from-sky-500/[0.06] via-card to-card hover:border-sky-500/35 dark:border-sky-400/20 dark:from-sky-500/[0.11]',
      titleClass: 'text-sky-700 dark:text-sky-300',
      valueClass: 'text-foreground',
      captionClass: 'text-muted-foreground',
      iconBoxClass:
        'border border-sky-500/20 bg-sky-500/12 text-sky-600 dark:text-sky-400',
    },
    {
      key: 'active',
      title: t('Active Keys'),
      icon: CheckCircle2,
      value: formatNumber(activeKeyCount, locale),
      caption:
        apiKeys.length > 0
          ? t('{{percent}}% of keys on this page', { percent: activeRate })
          : t('Ready for API requests'),
      dotClass: 'bg-emerald-500',
      cardClass:
        'border-emerald-500/20 bg-gradient-to-br from-emerald-500/[0.06] via-card to-card hover:border-emerald-500/35 dark:border-emerald-400/20 dark:from-emerald-500/[0.11]',
      titleClass: 'text-emerald-700 dark:text-emerald-300',
      valueClass: 'text-foreground',
      captionClass: 'text-muted-foreground',
      iconBoxClass:
        'border border-emerald-500/20 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400',
    },
    {
      key: 'inactive',
      title: t('Inactive Keys'),
      icon: CircleSlash,
      value: formatNumber(inactiveKeyCount, locale),
      caption:
        inactiveKeyCount === 0
          ? t('All keys in healthy state')
          : t('Disabled, expired, or exhausted'),
      dotClass: inactiveKeyCount > 0 ? 'bg-rose-500' : 'bg-orange-500',
      cardClass:
        inactiveKeyCount > 0
          ? 'border-rose-500/20 bg-gradient-to-br from-rose-500/[0.06] via-card to-card hover:border-rose-500/35 dark:border-rose-400/20 dark:from-rose-500/[0.11]'
          : 'border-orange-500/20 bg-gradient-to-br from-orange-500/[0.06] via-card to-card hover:border-orange-500/35 dark:border-orange-400/20 dark:from-orange-500/[0.11]',
      titleClass:
        inactiveKeyCount > 0
          ? 'text-rose-700 dark:text-rose-300'
          : 'text-orange-700 dark:text-orange-300',
      valueClass: 'text-foreground',
      captionClass: 'text-muted-foreground',
      iconBoxClass:
        inactiveKeyCount > 0
          ? 'border border-rose-500/20 bg-rose-500/12 text-rose-600 dark:text-rose-400'
          : 'border border-orange-500/20 bg-orange-500/12 text-orange-600 dark:text-orange-400',
    },
  ]

  const { table } = useDataTable({
    data: apiKeys,
    columns,
    enableRowSelection: true,
    columnFilters,
    columnVisibilityStorageKey: API_KEYS_COLUMN_VISIBILITY_STORAGE_KEY,
    globalFilter,
    pagination,
    globalFilterFn: () => true,
    onPaginationChange,
    onGlobalFilterChange,
    onColumnFiltersChange,
    manualPagination: true,
    totalCount,
    ensurePageInRange: data && !isError ? ensurePageInRange : undefined,
  })

  const columnVisibility = table.getState().columnVisibility
  useEffect(() => {
    // Restore the dates hidden by the previous default when adopting the combined time column.
    if (
      columnVisibility.activity_time === undefined &&
      columnVisibility.created_time === false &&
      columnVisibility.accessed_time === false &&
      columnVisibility.expired_time === false
    ) {
      table.setColumnVisibility((previous) => ({
        ...previous,
        activity_time: true,
        expired_time: true,
      }))
    }
  }, [columnVisibility, table])

  return (
    <div className='space-y-4'>
      {!isError && (
        <div className='grid gap-3 sm:grid-cols-3'>
          {summaryCards.map((card) => {
            const Icon = card.icon
            return (
              <div
                key={card.key}
                className={cn(
                  'flex min-w-0 items-start justify-between gap-3 rounded-xl border px-4 py-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors',
                  card.cardClass
                )}
              >
                <div className='min-w-0 flex-1'>
                  <span
                    className={cn(
                      'flex items-center gap-1.5 truncate text-xs font-medium',
                      card.titleClass
                    )}
                  >
                    <span
                      className={cn(
                        'size-1.5 shrink-0 rounded-full',
                        card.dotClass
                      )}
                      aria-hidden='true'
                    />
                    <span className='truncate'>{card.title}</span>
                  </span>
                  {isLoading ? (
                    <>
                      <Skeleton className='mt-2.5 h-7 w-16' />
                      <Skeleton className='mt-2 h-3.5 w-28' />
                    </>
                  ) : (
                    <>
                      <div
                        className={cn(
                          'mt-2 truncate text-[26px] leading-none font-semibold tracking-[-0.03em] tabular-nums',
                          card.valueClass
                        )}
                      >
                        {card.value}
                      </div>
                      <p
                        className={cn(
                          'mt-2 truncate text-xs',
                          card.captionClass
                        )}
                      >
                        {card.caption}
                      </p>
                    </>
                  )}
                </div>
                <span
                  className={cn(
                    'flex size-9 shrink-0 items-center justify-center rounded-lg',
                    card.iconBoxClass
                  )}
                  aria-hidden='true'
                >
                  <Icon className='size-4 stroke-[1.8]' />
                </span>
              </div>
            )
          })}
        </div>
      )}

      {/* Unified Claude Console card combining toolbar, table/card body, and pagination */}
      <div className='bg-card border-border overflow-hidden rounded-xl border'>
        <div className='border-border/70 border-b px-4 py-3'>
          <DataTableToolbar
            table={table}
            className='[&_input]:h-8 [&_input]:rounded-lg [&_input]:text-xs'
            searchPlaceholder={t('Filter by name...')}
            searchDebounceMs={500}
            additionalSearch={
              <div className='relative w-full sm:w-48 lg:w-56'>
                <KeyRound
                  className='text-muted-foreground/70 pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2'
                  aria-hidden='true'
                />
                <Input
                  placeholder={t('Filter by API key...')}
                  aria-label={t('Filter by API key...')}
                  value={tokenFilterInput}
                  onChange={(e) => setTokenFilterInput(e.target.value)}
                  className='h-8 rounded-lg pl-8 text-xs'
                />
              </div>
            }
            filters={[
              {
                columnId: 'status',
                title: t('Status'),
                options: API_KEY_STATUS_OPTIONS.map((option) => {
                  let dotClass = 'bg-muted-foreground/60'
                  if (option.value === String(API_KEY_STATUS.ENABLED)) {
                    dotClass = 'bg-emerald-500'
                  } else if (option.value === String(API_KEY_STATUS.EXPIRED)) {
                    dotClass = 'bg-destructive'
                  } else if (
                    option.value === String(API_KEY_STATUS.EXHAUSTED)
                  ) {
                    dotClass = 'bg-amber-500'
                  }
                  return {
                    ...option,
                    iconNode: (
                      <span
                        className={cn('size-2 rounded-full', dotClass)}
                        aria-hidden='true'
                      />
                    ),
                  }
                }),
                singleSelect: true,
              },
            ]}
            viewToggle={
              <DataTableViewModeToggle
                value={viewMode}
                onChange={setViewMode}
              />
            }
          />
        </div>

        {isError ? (
          <ErrorState
            title={errorTitle}
            description={detail && detail !== errorTitle ? detail : undefined}
            onRetry={() => void refetch()}
          />
        ) : (
          <DataTablePage
            table={table}
            columns={columns}
            isLoading={isLoading}
            isFetching={isFetching}
            fixedHeight={false}
            showPagination={false}
            toolbar={null}
            enableCardView
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            cardGridClassName='grid grid-cols-1 gap-3.5 p-4 lg:grid-cols-2 2xl:grid-cols-3'
            renderCard={(row) => <ApiKeyDesktopCard row={row} now={now} />}
            tableClassName='rounded-none border-0'
            tableHeaderClassName='bg-muted/30 [&_th]:h-10 [&_th]:text-xs [&_th]:font-medium [&_th]:text-muted-foreground'
            emptyTitle={t('No API Keys Found')}
            emptyDescription={t(
              'No API keys available. Create your first API key to get started.'
            )}
            emptyAction={
              <Button
                size='sm'
                className='mt-2 h-8 rounded-lg'
                onClick={() => setOpen('create')}
              >
                <Plus className='h-4 w-4' aria-hidden='true' />
                {t('Create API Key')}
              </Button>
            }
            skeletonKeyPrefix='api-keys-skeleton'
            applyHeaderSize
            mobile={
              <div className='p-3'>
                <ApiKeysMobileList
                  table={table}
                  isLoading={isLoading}
                  now={now}
                />
              </div>
            }
            getRowClassName={(row) =>
              cn(
                '[&_td]:py-3.5 transition-colors hover:bg-muted/30',
                isDisabledApiKeyRow(row.original, now) && DISABLED_ROW_DESKTOP
              )
            }
            bulkActions={<DataTableBulkActions table={table} />}
          />
        )}

        {!isError && !isLoading && (apiKeys.length > 0 || totalCount > 0) && (
          <div className='border-border/70 bg-muted/15 border-t px-4 py-2.5'>
            <DataTablePagination table={table} />
          </div>
        )}
      </div>
    </div>
  )
}
