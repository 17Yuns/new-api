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
import { isAxiosError } from 'axios'
import { useEffect, useId } from 'react'
import { useTranslation } from 'react-i18next'

import { CodeBlockFrame } from '@/components/ai-elements/code-block'
import { CopyButton } from '@/components/copy-button'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Badge } from '@/components/ui/badge'
import {
  DetailRow,
  DetailSection,
} from '@/features/usage-logs/components/dialogs/log-detail-layout'
import { toIntlLocale } from '@/i18n/languages'
import { formatBytes, formatNumber, formatTimestampToDate } from '@/lib/format'
import { getServerErrorMessage } from '@/lib/server-error-message'

import { getTrace, traceQueryOptions } from './api'
import { TraceStatusBadge } from './trace-status'

function PayloadPanel(props: {
  title: string
  body?: string
  headers?: Record<string, string[]> | null
  omitted?: string
}) {
  const { t } = useTranslation()
  const reasons: Record<string, string> = {
    binary: t('Binary or unsupported content was not stored.'),
    invalid: t('This body could not be safely parsed.'),
    partial: t('Only complete JSON events are shown.'),
    limit: t('Body exceeded the capture limit.'),
    fields: t('Only text fields are shown.'),
    websocket: t('Realtime WebSocket frames are not recorded.'),
  }
  let value = props.body ?? ''
  if (props.headers) value = JSON.stringify(props.headers, null, 2)
  if (props.body && !props.body.startsWith('data:')) {
    try {
      value = JSON.stringify(JSON.parse(props.body), null, 2)
    } catch {
      /* Multiple streaming events are already line-delimited. */
    }
  }
  return (
    <CodeBlockFrame
      showToolbar
      title={props.title}
      className='my-0 min-w-0'
      bodyClassName={props.headers ? 'max-h-36 p-3' : 'max-h-96 p-3'}
    >
      {props.omitted && (
        <p className='text-muted-foreground mb-1 text-xs'>
          {reasons[props.omitted]}
        </p>
      )}
      <pre className='text-xs break-all whitespace-pre-wrap'>
        {value || '—'}
      </pre>
    </CodeBlockFrame>
  )
}

export function TraceDetail(props: {
  requestId: string
  access: string
  onExpired: () => void
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const viewId = useId()
  const onExpired = props.onExpired
  const query = useQuery({
    ...traceQueryOptions,
    queryKey: ['relay-traces', viewId, props.requestId],
    queryFn: ({ signal }) => getTrace(props.access, props.requestId, signal),
    refetchOnWindowFocus: 'always',
    refetchInterval: (q) =>
      q.state.status === 'success' && q.state.data?.status === 'running'
        ? 2000
        : false,
  })
  const error = query.error
  useEffect(() => {
    if (
      isAxiosError(error) &&
      [401, 403].includes(error.response?.status ?? 0)
    ) {
      onExpired()
    }
  }, [error, onExpired])
  if (query.isError) {
    return (
      <ErrorState
        title={t('Failed to load request traces')}
        description={getServerErrorMessage(query.error)}
        onRetry={() => void query.refetch()}
      />
    )
  }
  const row = query.data
  if (!row) return <LoadingState />
  const payload = row.payload
  const notices = {
    disabled: t('Headers and bodies were not recorded.'),
    restricted: t('The current policy restricts access to this content.'),
    unavailable: t('Unable to decrypt this record.'),
    available: '',
  }
  return (
    <div className='min-w-0 space-y-4'>
      <div className='flex flex-wrap items-center gap-2'>
        <TraceStatusBadge status={row.status} />
        <Badge
          variant='outline'
          className='max-w-full break-all whitespace-normal'
        >
          {row.model || '—'}
        </Badge>
        {row.stream && <Badge variant='outline'>{t('Streaming')}</Badge>}
        {payload && (
          <Badge variant='outline'>
            {row.redacted ? t('Redacted') : t('Original content')}
          </Badge>
        )}
      </div>
      <div className='grid min-w-0 gap-2 sm:grid-cols-2'>
        <DetailRow
          label={t('Request ID')}
          value={
            <span className='flex min-w-0 items-center gap-1'>
              <span className='min-w-0 break-all'>{row.request_id}</span>
              <CopyButton className='size-6 shrink-0' value={row.request_id} />
            </span>
          }
          mono
        />
        <DetailRow label={t('User ID')} value={`#${row.user_id}`} />
        <DetailRow label={t('Request path')} value={row.route} mono />
        <DetailRow
          label={t('Start time')}
          value={formatTimestampToDate(row.started_ms, 'milliseconds')}
        />
        <DetailRow label='HTTP' value={row.http_status || '—'} />
        <DetailRow
          label={t('Duration')}
          value={`${formatNumber((row.finished_ms || row.updated_ms) - row.started_ms, locale)} ms`}
        />
        <DetailRow
          label={t('First byte')}
          value={
            row.response_bytes
              ? `${formatNumber(row.first_byte_ms, locale)} ms`
              : '—'
          }
        />
        <DetailRow
          label={t('Request / response')}
          value={`${formatBytes(row.request_bytes, locale)} / ${formatBytes(row.response_bytes, locale)}`}
        />
      </div>
      <DetailSection label={t('Channel path')}>
        {!row.attempts.length && (
          <p className='text-muted-foreground text-xs'>
            {t('No channel attempts')}
          </p>
        )}
        {row.attempts.map((attempt) => (
          <div
            key={attempt.number}
            className='flex flex-wrap items-center gap-x-3 gap-y-1 border-b py-2 text-xs last:border-b-0'
          >
            <span className='text-muted-foreground tabular-nums'>
              {formatNumber(attempt.number, locale)}
            </span>
            <TraceStatusBadge status={attempt.status} />
            <div className='min-w-0 flex-1 basis-48 break-all'>
              <strong>
                #{attempt.channel_id} {attempt.channel_name}
              </strong>{' '}
              · {attempt.provider}
              <div className='text-muted-foreground'>
                {[attempt.host, attempt.model].filter(Boolean).join(' · ')}
              </div>
            </div>
            {attempt.upstream_status && (
              <span>
                {t('Upstream')} HTTP {attempt.upstream_status}
              </span>
            )}
            {attempt.http_status && (
              <span>
                {t('Gateway')} HTTP {attempt.http_status}
              </span>
            )}
            <span className='tabular-nums'>
              {formatNumber(attempt.duration_ms, locale)} ms
            </span>
          </div>
        ))}
      </DetailSection>
      {payload ? (
        <div className='grid min-w-0 gap-3 sm:grid-cols-2'>
          <div className='min-w-0 space-y-3'>
            <PayloadPanel
              title={t('Request headers')}
              headers={payload.request_headers}
            />
            <PayloadPanel
              title={t('Request body')}
              body={payload.request_body}
              omitted={payload.request_omitted}
            />
          </div>
          <div className='min-w-0 space-y-3'>
            <PayloadPanel
              title={t('Response headers')}
              headers={payload.response_headers}
            />
            <PayloadPanel
              title={t('Response body')}
              body={payload.response_body}
              omitted={payload.response_omitted}
            />
          </div>
        </div>
      ) : (
        <p role='status' className='text-muted-foreground text-sm'>
          {notices[row.payload_status]}
        </p>
      )}
    </div>
  )
}
