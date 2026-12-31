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
import { Activity, TriangleAlert } from 'lucide-react'
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { toIntlLocale } from '@/i18n/languages'
import { formatBytes, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

import { isTagAggregateRow, parseChannelSettings } from '../lib/channel-utils'
import type { Channel } from '../types'
import { getChannelActivity, traceQueryOptions } from './api'
import { TraceTrigger } from './trace-trigger'
import type { ActivityReport, ChannelActivity } from './types'

type ActivityTarget = {
  channelId?: number
  ids: number[]
  name?: string
  limit: number
}

const ActivityContext = createContext<{
  report: ActivityReport | null | undefined
  open: (target: ActivityTarget) => void
} | null>(null)

export function ChannelActivityProvider(props: { children: ReactNode }) {
  const [target, setTarget] = useState<ActivityTarget | null>(null)
  const userId = useAuthStore((s) => s.auth.user?.id)
  const query = useQuery({
    ...traceQueryOptions,
    queryKey: ['channel-activity', userId],
    queryFn: ({ signal }) => getChannelActivity(signal),
    refetchInterval: 2000,
    enabled: Boolean(userId),
  })
  const report = query.isError ? null : query.data
  const value = useMemo(() => ({ report, open: setTarget }), [report])
  return (
    <ActivityContext value={value}>
      {props.children}
      {target && (
        <ActivityDialog target={target} onClose={() => setTarget(null)} />
      )}
    </ActivityContext>
  )
}

export function ActivitySummary() {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const data = useContext(ActivityContext)?.report
  if (!data) {
    return data === null ? (
      <span className='text-destructive text-xs'>
        {t('Live activity unavailable')}
      </span>
    ) : null
  }
  const concurrent = Object.values(data.channels).reduce(
    (sum, item) => sum + item.active,
    0
  )
  return (
    <div className='flex items-center gap-1.5 text-xs tabular-nums'>
      <Activity aria-hidden className='text-primary size-4' />
      {t('{{countLabel}} active', {
        countLabel: formatNumber(concurrent, locale),
      })}
      {data.dropped > 0 && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant='ghost'
                size='icon'
                className='size-6'
                aria-label={t('Incomplete trace data')}
              />
            }
          >
            <TriangleAlert className='size-4 text-amber-600' />
          </TooltipTrigger>
          <TooltipContent>
            {t('Some traces or payloads could not be saved.')}
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  )
}

function sumActivity(report: ActivityReport, ids: number[]): ChannelActivity {
  const result: ChannelActivity = {
    active: 0,
    started: 0,
    succeeded: 0,
    failed: 0,
    cancelled: 0,
    rejected: 0,
    retries: 0,
    duration_ms: 0,
    response_bytes: 0,
  }
  for (const id of ids) {
    const activity = report.channels[id]
    if (!activity) continue
    for (const key of Object.keys(result) as Array<keyof ChannelActivity>) {
      result[key] += activity[key]
    }
  }
  return result
}

export function ChannelActivityCell(props: {
  channel: Channel
  showName: boolean
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const activity = useContext(ActivityContext)
  const report = activity?.report
  const channel = props.channel
  const group = isTagAggregateRow(channel)
  const ids = group ? channel.children.map((child) => child.id) : [channel.id]
  const stats = report && sumActivity(report, ids)
  const limit = group
    ? 0
    : (parseChannelSettings(channel.setting)?.concurrency_limit ?? 0)
  const count = stats ? formatNumber(stats.active, locale) : '—'
  const capacity =
    limit > 0 ? `${count} / ${formatNumber(limit, locale)}` : count
  return (
    <Button
      variant='ghost'
      size='sm'
      onClick={() =>
        activity?.open({
          channelId: group ? undefined : channel.id,
          ids,
          name: props.showName ? channel.name : undefined,
          limit,
        })
      }
      aria-label={t('Live activity')}
      className='h-auto min-w-0 flex-wrap justify-start gap-x-2 gap-y-0 px-1 py-0.5 text-xs tabular-nums'
    >
      <span
        className={cn(
          'flex items-center gap-1 font-semibold',
          Boolean(stats?.active) && 'text-primary',
          limit > 0 &&
            stats &&
            stats.active >= limit &&
            'text-amber-600 dark:text-amber-400'
        )}
      >
        <Activity className='size-3.5' aria-hidden />
        {capacity}
      </span>
      {stats && (
        <span className='text-muted-foreground text-[11px]'>
          {formatNumber(stats.started, locale)} RPM
        </span>
      )}
    </Button>
  )
}

function ActivityDialog({
  target,
  onClose,
}: {
  target: ActivityTarget
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const report = useContext(ActivityContext)?.report
  const stats = report && sumActivity(report, target.ids)
  const count = stats ? formatNumber(stats.active, locale) : '—'
  const capacity =
    target.limit > 0
      ? `${count} / ${formatNumber(target.limit, locale)}`
      : count
  const completed = stats ? stats.succeeded + stats.failed + stats.cancelled : 0
  const metrics = stats
    ? [
        [
          target.limit > 0 ? t('Active / limit') : t('Active requests'),
          capacity,
        ],
        [t('Requests started'), formatNumber(stats.started, locale)],
        [t('Successful'), formatNumber(stats.succeeded, locale)],
        [t('Failed'), formatNumber(stats.failed, locale)],
        [t('Cancelled'), formatNumber(stats.cancelled, locale)],
        [t('Rejected'), formatNumber(stats.rejected, locale)],
        [t('Retries'), formatNumber(stats.retries, locale)],
        [
          t('Average duration'),
          completed
            ? `${formatNumber(stats.duration_ms / completed, locale)} ms`
            : '—',
        ],
        [t('Response size'), formatBytes(stats.response_bytes, locale)],
      ]
    : []
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={t('Live activity')}
      description={t(
        'Current concurrency and attempts in the last 60 seconds. Updates every 2 seconds.'
      )}
      contentClassName='sm:max-w-lg'
      bodyClassName='space-y-3'
    >
      {target.name && (
        <p className='text-sm font-medium break-all'>{target.name}</p>
      )}
      {!stats && <p role='status'>{t('Live activity unavailable')}</p>}
      <dl className='grid grid-cols-2 gap-2 sm:grid-cols-3'>
        {metrics.map(([key, value]) => (
          <div key={key} className='bg-muted/40 rounded-lg border p-3'>
            <dt className='text-muted-foreground text-xs'>{key}</dt>
            <dd className='mt-1 text-base font-semibold tabular-nums'>
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {target.channelId !== undefined && (
        <TraceTrigger channelId={target.channelId} />
      )}
    </Dialog>
  )
}
