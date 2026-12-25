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
import { ChevronDown, Globe, Zap } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useApiInfo } from '@/features/dashboard/hooks/use-status-data'
import {
  getDefaultPingStatus,
  getLatencyColorClass,
  testUrlLatency,
} from '@/features/dashboard/lib/api-info'
import type { ApiInfoItem, PingStatusMap } from '@/features/dashboard/types'
import { useStatus } from '@/hooks/use-status'
import { getBgColorClass } from '@/lib/colors'
import { cn } from '@/lib/utils'

const COLLAPSED_ROUTE_LIMIT = 6

type RouteCardTone = {
  card: string
  title: string
  urlBox: string
  action: string
}

function getRouteCardTone(color?: string): RouteCardTone {
  switch (color) {
    case 'green':
    case 'light-green':
    case 'lime':
    case 'teal':
      return {
        card: 'border-emerald-500/20 bg-gradient-to-br from-emerald-500/[0.06] via-card to-card hover:border-emerald-500/35 dark:border-emerald-400/20 dark:from-emerald-500/[0.11]',
        title: 'text-emerald-800 dark:text-emerald-200',
        urlBox: 'border-emerald-500/15 bg-background/85',
        action:
          'text-emerald-700/75 hover:bg-emerald-500/10 hover:text-emerald-800 dark:text-emerald-300',
      }
    case 'orange':
    case 'amber':
    case 'yellow':
      return {
        card: 'border-orange-500/20 bg-gradient-to-br from-orange-500/[0.06] via-card to-card hover:border-orange-500/35 dark:border-orange-400/20 dark:from-orange-500/[0.11]',
        title: 'text-orange-800 dark:text-orange-200',
        urlBox: 'border-orange-500/15 bg-background/85',
        action:
          'text-orange-700/75 hover:bg-orange-500/10 hover:text-orange-800 dark:text-orange-300',
      }
    case 'purple':
    case 'violet':
    case 'indigo':
      return {
        card: 'border-violet-500/20 bg-gradient-to-br from-violet-500/[0.06] via-card to-card hover:border-violet-500/35 dark:border-violet-400/20 dark:from-violet-500/[0.11]',
        title: 'text-violet-800 dark:text-violet-200',
        urlBox: 'border-violet-500/15 bg-background/85',
        action:
          'text-violet-700/75 hover:bg-violet-500/10 hover:text-violet-800 dark:text-violet-300',
      }
    case 'red':
    case 'pink':
      return {
        card: 'border-rose-500/20 bg-gradient-to-br from-rose-500/[0.06] via-card to-card hover:border-rose-500/35 dark:border-rose-400/20 dark:from-rose-500/[0.11]',
        title: 'text-rose-800 dark:text-rose-200',
        urlBox: 'border-rose-500/15 bg-background/85',
        action:
          'text-rose-700/75 hover:bg-rose-500/10 hover:text-rose-800 dark:text-rose-300',
      }
    case 'grey':
    case 'slate':
      return {
        card: 'border-border/80 bg-muted/25 hover:border-border',
        title: 'text-foreground',
        urlBox: 'border-border/70 bg-background/85',
        action: 'text-muted-foreground hover:bg-muted hover:text-foreground',
      }
    case 'blue':
    case 'cyan':
    case 'light-blue':
    default:
      return {
        card: 'border-sky-500/20 bg-gradient-to-br from-sky-500/[0.06] via-card to-card hover:border-sky-500/35 dark:border-sky-400/20 dark:from-sky-500/[0.11]',
        title: 'text-sky-800 dark:text-sky-200',
        urlBox: 'border-sky-500/15 bg-background/85',
        action:
          'text-sky-700/75 hover:bg-sky-500/10 hover:text-sky-800 dark:text-sky-300',
      }
  }
}

type ApiEndpointsPanelProps = {
  className?: string
}

export function ApiEndpointsPanel({ className }: ApiEndpointsPanelProps = {}) {
  const { t } = useTranslation()
  const { status, loading } = useStatus()
  const { items } = useApiInfo()
  const [pingStatus, setPingStatus] = useState<PingStatusMap>({})
  const [expanded, setExpanded] = useState(false)

  const serverAddress =
    (typeof status?.server_address === 'string' &&
      status.server_address.trim()) ||
    ''

  const addresses = useMemo<ApiInfoItem[]>(() => {
    if (items.length > 0) return items
    return [
      {
        id: 0,
        url: serverAddress || window.location.origin,
        route: serverAddress ? t('Default API address') : t('Current domain'),
        description: '',
        color: 'blue',
      },
    ]
  }, [items, serverAddress, t])

  const handleTest = useCallback(async (url: string) => {
    setPingStatus((prev) => ({
      ...prev,
      [url]: { latency: null, testing: true, error: false },
    }))
    const result = await testUrlLatency(url)
    setPingStatus((prev) => ({ ...prev, [url]: result }))
  }, [])

  const visibleAddresses =
    expanded || addresses.length <= COLLAPSED_ROUTE_LIMIT
      ? addresses
      : addresses.slice(0, COLLAPSED_ROUTE_LIMIT)

  const handleTestAll = useCallback(() => {
    for (const addr of visibleAddresses) {
      void handleTest(addr.url)
    }
  }, [visibleAddresses, handleTest])

  if (loading) {
    return (
      <div
        className={cn(
          'bg-card border-border space-y-3 rounded-xl border p-4',
          className
        )}
      >
        <Skeleton className='h-5 w-40' />
        <div className='grid gap-3 md:grid-cols-3'>
          <Skeleton className='h-24 rounded-lg' />
          <Skeleton className='h-24 rounded-lg' />
          <Skeleton className='h-24 rounded-lg' />
        </div>
      </div>
    )
  }

  const isAnyTesting = visibleAddresses.some(
    (addr) => pingStatus[addr.url]?.testing
  )
  const hasOverflow = addresses.length > COLLAPSED_ROUTE_LIMIT
  let gridColsClass = 'md:grid-cols-2 xl:grid-cols-3'
  if (visibleAddresses.length === 1) {
    gridColsClass = 'grid-cols-1'
  } else if (visibleAddresses.length === 2) {
    gridColsClass = 'md:grid-cols-2'
  }

  return (
    <section
      aria-label={t('API Addresses')}
      className={cn(
        'bg-card border-border overflow-hidden rounded-xl border shadow-[0_1px_2px_rgba(0,0,0,0.03)]',
        className
      )}
    >
      <div className='bg-muted/25 border-border/65 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5'>
        <div className='flex items-center gap-2'>
          <span className='flex size-6 shrink-0 items-center justify-center rounded-md bg-sky-500/12 text-sky-600 dark:bg-sky-400/15 dark:text-sky-400'>
            <Globe className='size-3.5' aria-hidden='true' />
          </span>
          <h3 className='text-foreground text-[13px] font-semibold'>
            {t('API Addresses')}
          </h3>
          {addresses.length > 1 && (
            <span className='rounded-full border border-sky-500/20 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-700 tabular-nums dark:text-sky-300'>
              {addresses.length}
            </span>
          )}
        </div>

        <div className='flex items-center gap-1.5'>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            onClick={handleTestAll}
            disabled={isAnyTesting}
            className='text-muted-foreground hover:text-foreground h-7 gap-1.5 rounded-md px-2 text-xs'
          >
            <Zap
              className={cn(
                'size-3.5 text-amber-500',
                isAnyTesting && 'animate-pulse'
              )}
              aria-hidden='true'
            />
            <span>{t('Test Latency')}</span>
          </Button>

          {hasOverflow && (
            <Button
              type='button'
              variant='ghost'
              size='sm'
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
              className='text-muted-foreground hover:text-foreground h-7 gap-1 rounded-md px-2 text-xs'
            >
              <span>
                {expanded
                  ? t('Collapse')
                  : `${t('Expand')} (${addresses.length})`}
              </span>
              <ChevronDown
                className={cn(
                  'size-3.5 transition-transform duration-200',
                  expanded && 'rotate-180'
                )}
                aria-hidden='true'
              />
            </Button>
          )}
        </div>
      </div>

      <div
        role='list'
        className={cn('grid grid-cols-1 gap-3 p-3.5', gridColsClass)}
      >
        {visibleAddresses.map((endpoint) => {
          const ping = pingStatus[endpoint.url] ?? getDefaultPingStatus()
          const tone = getRouteCardTone(endpoint.color)
          return (
            <div
              key={`${endpoint.route}-${endpoint.url}`}
              role='listitem'
              className={cn(
                'flex min-w-0 flex-col justify-between gap-2.5 rounded-lg border px-3.5 py-3 transition-colors',
                tone.card
              )}
            >
              <div className='flex items-center justify-between gap-2'>
                <div className='flex min-w-0 items-center gap-2'>
                  <span
                    className={cn(
                      'size-2 shrink-0 rounded-full',
                      getBgColorClass(endpoint.color)
                    )}
                    aria-hidden='true'
                  />
                  <span
                    className={cn(
                      'truncate text-[13px] font-semibold',
                      tone.title
                    )}
                  >
                    {endpoint.route}
                  </span>
                </div>

                <div className='flex shrink-0 items-center gap-1'>
                  <LatencyBadge status={ping} />
                  <Button
                    type='button'
                    variant='ghost'
                    size='icon-sm'
                    onClick={() => void handleTest(endpoint.url)}
                    disabled={ping.testing}
                    title={t('Test Latency')}
                    aria-label={`${t('Test Latency')}: ${endpoint.route}`}
                    className={cn('size-6 rounded-md', tone.action)}
                  >
                    <Zap
                      className={cn(
                        'size-3',
                        ping.testing && 'animate-pulse text-amber-500'
                      )}
                      aria-hidden='true'
                    />
                  </Button>
                  <CopyButton
                    value={endpoint.url}
                    size='sm'
                    tooltip={t('Copy API URL')}
                    aria-label={`${t('Copy API URL')}: ${endpoint.url}`}
                    className={cn('size-6 rounded-md', tone.action)}
                    iconClassName='size-3'
                  />
                </div>
              </div>

              <div
                className={cn(
                  'min-w-0 rounded-md border px-2.5 py-1.5',
                  tone.urlBox
                )}
              >
                <code className='text-foreground/90 block font-mono text-xs leading-relaxed font-medium break-all select-text'>
                  {endpoint.url}
                </code>
              </div>

              {endpoint.description && (
                <p className='text-muted-foreground text-xs leading-snug break-words'>
                  {endpoint.description}
                </p>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

function LatencyBadge(props: {
  status: { latency: number | null; testing: boolean; error: boolean }
}) {
  const { t } = useTranslation()
  if (props.status.testing) {
    return (
      <span className='text-muted-foreground animate-pulse font-mono text-[11px]'>
        {t('Testing...')}
      </span>
    )
  }
  if (props.status.latency !== null) {
    return (
      <span
        className={cn(
          'font-mono text-[11px] font-medium tabular-nums',
          getLatencyColorClass(props.status.latency)
        )}
      >
        {props.status.latency} ms
      </span>
    )
  }
  if (props.status.error) {
    return (
      <span className='text-muted-foreground font-mono text-[11px]'>
        {t('N/A')}
      </span>
    )
  }
  return null
}
