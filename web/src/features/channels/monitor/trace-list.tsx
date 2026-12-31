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
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { StaticDataTable } from '@/components/data-table'
import { EmptyState } from '@/components/empty-state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber, formatTimestampToDate } from '@/lib/format'

import { traceFiltersSchema } from '../lib/trace-policy'
import { TraceStatusBadge } from './trace-status'
import type { TraceRow, TraceSearch } from './types'
import { useTraceLabels } from './use-trace-labels'

export function TraceFilters(props: {
  search: TraceSearch
  onSearch: (filters: TraceSearch) => void
}) {
  const { t } = useTranslation()
  const labels = useTraceLabels()
  const form = useForm({
    resolver: zodResolver(traceFiltersSchema),
    defaultValues: {
      channel_id: props.search.channel_id ?? '',
      user_id: props.search.user_id ?? '',
      model: props.search.model ?? '',
      request_id: props.search.request_id ?? '',
      status: props.search.status ?? '',
    },
  })
  const fields = [
    ['request_id', t('Request ID')],
    ['model', t('Model')],
    ['user_id', t('User ID')],
    ['channel_id', t('Channel ID')],
  ] as const
  return (
    <form
      autoComplete='off'
      onSubmit={form.handleSubmit(props.onSearch)}
      className='grid grid-cols-2 items-start gap-2 sm:grid-cols-3 lg:grid-cols-[1.8fr_1.4fr_1fr_1fr_1.2fr_auto]'
    >
      {fields.map(([key, label]) => (
        <div key={key} className='min-w-0'>
          <Input
            aria-label={label}
            aria-invalid={Boolean(form.formState.errors[key])}
            placeholder={label}
            {...form.register(key)}
          />
          {form.formState.errors[key] && (
            <p role='alert' className='text-destructive text-xs'>
              {t('Invalid parameters')}
            </p>
          )}
        </div>
      ))}
      <NativeSelect
        aria-label={t('Status')}
        className='w-full'
        {...form.register('status')}
      >
        <NativeSelectOption value=''>{t('All statuses')}</NativeSelectOption>
        {Object.entries(labels).map(([value, label]) => (
          <NativeSelectOption value={value} key={value}>
            {label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <div className='flex items-center gap-1'>
        <Button type='submit' size='sm'>
          {t('Search')}
        </Button>
        <Button
          type='button'
          variant='ghost'
          size='sm'
          onClick={() => {
            form.reset({
              request_id: '',
              channel_id: '',
              model: '',
              user_id: '',
              status: '',
            })
            props.onSearch({})
          }}
        >
          {t('Reset')}
        </Button>
      </div>
    </form>
  )
}

export function TraceList(props: {
  rows: TraceRow[]
  onSelect: (id: string) => void
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  if (!props.rows.length) {
    return <EmptyState title={t('No request traces found')} />
  }
  return (
    <StaticDataTable
      data={props.rows}
      getRowKey={(row) => row.request_id}
      className='overflow-auto md:max-h-[50dvh]'
      tableClassName='max-md:block max-md:[&_thead]:sr-only max-md:[&_tbody]:block'
      getRowClassName={() =>
        'max-md:grid max-md:h-auto! max-md:grid-cols-[minmax(0,1fr)_auto_auto] max-md:items-center max-md:gap-1 max-md:p-2 max-md:[&_td]:p-1'
      }
      columns={[
        {
          id: 'request',
          cellClassName: 'max-md:col-span-2',
          header: t('Request ID'),
          cell: (row) => (
            <Button
              size='sm'
              variant='link'
              className='h-auto max-w-full flex-col items-start gap-0 p-0 text-start whitespace-normal md:max-w-48'
              onClick={() => props.onSelect(row.request_id)}
              aria-label={`${t('View request trace')} ${row.request_id}`}
            >
              <span className='text-xs'>
                {formatTimestampToDate(row.started_ms, 'milliseconds')}
              </span>
              <span className='text-muted-foreground font-mono text-[11px]'>
                …{row.request_id.slice(-12)}
              </span>
            </Button>
          ),
        },
        {
          id: 'status',
          cellClassName: 'max-md:justify-self-end',
          header: t('Status'),
          cell: (row) => (
            <div className='flex flex-col items-start gap-1'>
              <TraceStatusBadge status={row.status} />
              <span className='text-muted-foreground text-xs tabular-nums'>
                {formatNumber(
                  (row.finished_ms || row.updated_ms) - row.started_ms,
                  locale
                )}{' '}
                ms
              </span>
            </div>
          ),
        },
        {
          id: 'user',
          cellClassName: 'max-md:col-start-2 max-md:row-start-2 max-md:text-xs',
          header: t('User ID'),
          cell: (row) => <span>#{row.user_id}</span>,
        },
        {
          id: 'model',
          cellClassName: 'max-md:col-start-1 max-md:row-start-2 max-md:text-xs',
          header: t('Model'),
          cell: (row) => (
            <div className='max-w-40 truncate' title={row.model}>
              {row.model || '—'}
            </div>
          ),
        },
        {
          id: 'route',
          cellClassName: 'max-md:col-span-2',
          header: t('Channel path'),
          cell: (row) => (
            <div className='text-xs [overflow-wrap:anywhere] whitespace-normal md:max-w-60'>
              <span className='text-muted-foreground block md:hidden'>
                {t('Channel path')}
              </span>
              {row.attempts
                .map((a) => `#${a.channel_id} ${a.channel_name}`)
                .join(' → ') || '—'}
            </div>
          ),
        },
        {
          id: 'http',
          header: 'HTTP',
          cellClassName:
            'max-md:col-start-3 max-md:row-start-2 max-md:text-end max-md:text-xs',
          cell: (row) => (
            <span>
              <span className='md:hidden'>HTTP </span>
              {row.http_status || '—'}
            </span>
          ),
        },
        {
          id: 'action',
          cellClassName: 'max-md:justify-self-end',
          header: t('Details'),
          cell: (row) => (
            <Button
              size='sm'
              variant='outline'
              onClick={() => props.onSelect(row.request_id)}
            >
              {t('Details')}
            </Button>
          ),
        },
      ]}
    />
  )
}
