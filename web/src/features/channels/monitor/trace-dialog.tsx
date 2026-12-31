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
import { ArrowLeft, Settings2 } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { formatTimestampToDate } from '@/lib/format'
import { getServerErrorMessage } from '@/lib/server-error-message'

import { getTraces, traceQueryOptions } from './api'
import { TraceDetail } from './trace-detail'
import { TraceFilters, TraceList } from './trace-list'
import { TraceSettings } from './trace-settings'
import type { TraceSearch, TraceAccess } from './types'

type TraceDialogProps = {
  grant: TraceAccess
  channelId?: number
  requestId?: string
  onClose: () => void
  onExpired: () => void
}

export default function TraceDialog(props: TraceDialogProps) {
  const { t } = useTranslation()
  const refreshId = useId()
  const viewId = useId()
  const [search, setSearch] = useState<TraceSearch>({
    channel_id: props.channelId?.toString(),
  })
  const [pages, setPages] = useState<string[]>([])
  const [selected, setSelected] = useState(props.requestId)
  const [settings, setSettings] = useState(false)
  const [auto, setAuto] = useState(true)
  const onExpired = props.onExpired
  const before = pages.at(-1)
  const query = useQuery({
    ...traceQueryOptions,
    queryKey: ['relay-traces', viewId, search, before],
    queryFn: ({ signal }) =>
      getTraces(props.grant.access, { ...search, before }, signal),
    enabled: !selected && !settings,
    refetchInterval: auto && !before ? 2000 : false,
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
  const policy = query.data?.policy
  const next = query.data?.before
  let list
  if (query.isError) {
    list = (
      <ErrorState
        title={t('Failed to load request traces')}
        description={getServerErrorMessage(query.error)}
        onRetry={() => void query.refetch()}
      />
    )
  } else if (query.data) {
    list = <TraceList rows={query.data.items} onSelect={setSelected} />
  } else {
    list = <LoadingState />
  }
  let mode = t('Metadata only')
  if (policy?.capture) {
    mode = policy.redact ? t('Redacted') : t('Original content')
  }
  if (!policy?.enabled) mode = t('Tracing disabled')
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
      title={t('Request traces')}
      contentHeight='min(74dvh, 820px)'
      contentClassName='max-sm:w-[calc(100vw-1.5rem)] sm:max-w-5xl'
      bodyClassName='space-y-3'
      description={t('Verified until {{time}} · Access is audited', {
        time: formatTimestampToDate(props.grant.expires_ms, 'milliseconds'),
      })}
    >
      {selected ? (
        <>
          {!props.requestId && (
            <Button
              size='sm'
              variant='outline'
              onClick={() => setSelected(undefined)}
            >
              <ArrowLeft aria-hidden />
              {t('Back to list')}
            </Button>
          )}
          <TraceDetail
            requestId={selected}
            access={props.grant.access}
            onExpired={onExpired}
          />
        </>
      ) : (
        <>
          <div className='flex flex-wrap items-center gap-2'>
            {policy && <Badge variant='outline'>{mode}</Badge>}
            <div className='ms-auto flex items-center gap-2'>
              <Label htmlFor={refreshId} className='text-xs'>
                {t('Auto refresh')}
              </Label>
              <Switch
                id={refreshId}
                size='sm'
                checked={auto && !before}
                onCheckedChange={setAuto}
                disabled={Boolean(before)}
              />
            </div>
            <Button
              variant='outline'
              size='sm'
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              {t('Refresh')}
            </Button>
            <Button
              size='sm'
              variant='outline'
              disabled={!policy || query.isError}
              onClick={() => setSettings(true)}
            >
              <Settings2 aria-hidden />
              {t('Trace settings')}
            </Button>
          </div>
          <TraceFilters
            search={search}
            onSearch={(filters) => {
              setSearch(filters)
              setPages([])
            }}
          />
          {list}
          <div className='flex flex-wrap items-center justify-end gap-2'>
            <Button
              variant='outline'
              size='sm'
              disabled={!pages.length}
              onClick={() => setPages((prev) => prev.slice(0, -1))}
            >
              {t('Previous')}
            </Button>
            <Button
              variant='outline'
              size='sm'
              disabled={!next || query.isError || query.isFetching}
              onClick={() => {
                if (next) setPages((prev) => [...prev, next])
              }}
            >
              {t('Next')}
            </Button>
          </div>
          {settings && policy && (
            <TraceSettings
              access={props.grant.access}
              policy={policy}
              onExpired={onExpired}
              onClose={() => setSettings(false)}
            />
          )}
        </>
      )}
    </Dialog>
  )
}
