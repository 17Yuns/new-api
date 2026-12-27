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
import { ViewIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import type { ColumnDef } from '@tanstack/react-table'
/* eslint-disable react-refresh/only-export-components */
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { StatusBadge } from '@/components/status-badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { getUserAvatarFallback, getUserAvatarStyle } from '@/lib/avatar'
import { formatTimestampToDate } from '@/lib/format'
import { translateServerText } from '@/lib/server-error-message'
import { cn } from '@/lib/utils'

import { taskActionMapper, taskStatusMapper } from '../../lib/mappers'
import type { TaskLog } from '../../types'
import { TaskDetailsDialog } from '../dialogs/task-details-dialog'
import { ModelBadge } from '../model-badge'
import { PluginAuthorLink } from '../plugin-author-link'
import { TaskArtifactsCell } from '../task-artifacts'
import { TaskMediaBadges } from '../task-media-badges'
import { useUsageLogsContext } from '../usage-logs-provider'
import {
  createDurationColumn,
  createChannelColumn,
  createProgressColumn,
} from './column-helpers'

const TASK_PLATFORM_MODEL_FALLBACK: Record<
  string,
  { name: string; providerHint?: string }
> = {
  mj: { name: 'Midjourney', providerHint: 'midjourney' },
  midjourney: { name: 'Midjourney', providerHint: 'midjourney' },
  openai: { name: 'OpenAI', providerHint: 'openai/' },
  openai_image: { name: 'OpenAI', providerHint: 'openai/' },
  sora: { name: 'Sora', providerHint: 'sora' },
  suno: { name: 'Suno', providerHint: 'suno' },
  sunoapi: { name: 'Suno', providerHint: 'suno' },
  kling: { name: 'Kling', providerHint: 'kling' },
  veo: { name: 'Veo', providerHint: 'veo' },
  runway: { name: 'Runway', providerHint: 'runway' },
  luma: { name: 'Luma', providerHint: 'luma' },
  vidu: { name: 'Vidu', providerHint: 'vidu' },
  jimeng: { name: 'Jimeng', providerHint: 'jimeng' },
  jimeng_video: { name: 'Jimeng', providerHint: 'jimeng' },
  wan: { name: 'Wan', providerHint: 'wan-2.1' },
  hailuo: { name: 'Hailuo', providerHint: 'hailuo' },
  minimax_video: { name: 'MiniMax', providerHint: 'minimax' },
  doubao_video: { name: 'Doubao', providerHint: 'doubao' },
  seedream: { name: 'Seedream', providerHint: 'seedream' },
  imagen: { name: 'Imagen', providerHint: 'imagen' },
}

function resolveTaskModel(log: TaskLog): {
  modelName: string
  actualModel?: string
  providerHint?: string
} | null {
  const originModel = log.properties?.origin_model_name?.trim() || ''
  const upstreamModel = log.properties?.upstream_model_name?.trim() || ''
  const platformKey = (log.platform || '').trim().toLowerCase()
  const platformFallback = TASK_PLATFORM_MODEL_FALLBACK[platformKey]
  const providerHint =
    platformFallback?.providerHint || platformKey || undefined

  if (originModel) {
    return {
      modelName: originModel,
      actualModel:
        upstreamModel && upstreamModel !== originModel
          ? upstreamModel
          : undefined,
      providerHint,
    }
  }

  if (upstreamModel) {
    return {
      modelName: upstreamModel,
      providerHint,
    }
  }

  if (platformFallback) {
    return {
      modelName: platformFallback.name,
      providerHint: platformFallback.providerHint,
    }
  }

  const rawPlatform = (log.platform || '').trim()
  if (rawPlatform) {
    return {
      modelName: rawPlatform,
      providerHint,
    }
  }

  return null
}

function TaskDetailsCell(props: {
  log: TaskLog
  isAdmin: boolean
  isRoot: boolean
}) {
  const { t } = useTranslation()
  const [dialogOpen, setDialogOpen] = useState(false)
  const promptPreview = props.log.prompt || props.log.properties?.input || ''

  let summaryLine: React.ReactNode = null
  if (props.log.fail_reason) {
    summaryLine = (
      <span className='max-w-full truncate text-xs text-red-600 dark:text-red-400'>
        {translateServerText(t, props.log.fail_reason)}
      </span>
    )
  } else if (promptPreview) {
    summaryLine = (
      <span className='text-muted-foreground max-w-full truncate text-xs'>
        {promptPreview}
      </span>
    )
  }

  return (
    <>
      <div className='flex max-w-[220px] flex-col items-start gap-1'>
        <button
          type='button'
          className='text-foreground inline-flex items-center gap-1 text-xs font-medium hover:underline'
          onClick={() => setDialogOpen(true)}
        >
          <HugeiconsIcon
            icon={ViewIcon}
            className='size-3'
            strokeWidth={2}
            aria-hidden='true'
          />
          {t('View details')}
        </button>
        {summaryLine}
      </div>
      <TaskDetailsDialog
        log={props.log}
        isAdmin={props.isAdmin}
        isRoot={props.isRoot}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
      />
    </>
  )
}

export function useTaskLogsColumns(
  isAdmin: boolean,
  isRoot: boolean
): ColumnDef<TaskLog>[] {
  const { t } = useTranslation()
  return useMemo(() => {
    const columns: ColumnDef<TaskLog>[] = [
      {
        accessorKey: 'submit_time',
        header: t('Submit Time'),
        cell: ({ row }) => {
          const log = row.original
          const submitTime = row.getValue('submit_time') as number

          return (
            <div className='flex min-w-0 flex-col gap-0.5'>
              <span className='truncate font-mono text-xs tabular-nums'>
                {formatTimestampToDate(submitTime, 'seconds')}
              </span>
              {log.finish_time ? (
                <span className='text-muted-foreground/60 truncate font-mono text-[11px] tabular-nums'>
                  {formatTimestampToDate(log.finish_time, 'seconds')}
                </span>
              ) : (
                <span className='text-muted-foreground/50 text-[11px]'>-</span>
              )}
            </div>
          )
        },
        size: 180,
      },
    ]

    if (isAdmin) {
      columns.push(
        createChannelColumn<TaskLog>({ headerLabel: t('Channel') }),
        {
          id: 'user',
          header: t('User'),
          accessorFn: (row) => row.username || row.user_id,
          cell: function UserCell({ row }) {
            const {
              sensitiveVisible,
              setSelectedUserId,
              setUserInfoDialogOpen,
            } = useUsageLogsContext()
            const log = row.original
            const displayName = log.username || String(log.user_id || '?')

            return (
              <button
                type='button'
                className='flex items-center gap-1.5 text-left'
                onClick={(e) => {
                  e.stopPropagation()
                  setSelectedUserId(log.user_id)
                  setUserInfoDialogOpen(true)
                }}
              >
                <Avatar className='ring-border/60 size-6 ring-1 max-sm:hidden'>
                  <AvatarFallback
                    className={cn(
                      'text-[11px] font-semibold',
                      !sensitiveVisible && 'bg-muted text-muted-foreground'
                    )}
                    style={
                      sensitiveVisible
                        ? getUserAvatarStyle(displayName)
                        : undefined
                    }
                  >
                    {sensitiveVisible
                      ? getUserAvatarFallback(displayName)
                      : '•'}
                  </AvatarFallback>
                </Avatar>
                <span className='text-muted-foreground truncate text-sm hover:underline'>
                  {sensitiveVisible ? displayName : '••••'}
                </span>
              </button>
            )
          },
        },
        {
          id: 'plugin',
          header: t('Plugin'),
          accessorFn: (row) => row.admin_info?.task_plugin?.key ?? '',
          cell: ({ row }) => {
            const plugin = row.original.admin_info?.task_plugin
            if (!plugin) {
              return <span className='text-muted-foreground/60 text-xs'>-</span>
            }
            return (
              <div className='flex max-w-[170px] flex-col gap-0.5'>
                <span className='truncate text-xs font-medium'>
                  {plugin.name || plugin.key}
                </span>
                <span className='text-muted-foreground truncate font-mono text-[11px]'>
                  {plugin.key}
                  {plugin.version ? ` @ ${plugin.version}` : ''}
                </span>
                {plugin.author ? (
                  <PluginAuthorLink
                    author={plugin.author}
                    showUrl
                    className='text-muted-foreground text-[11px]'
                  />
                ) : null}
              </div>
            )
          },
        }
      )
    }

    columns.push(
      {
        id: 'model',
        header: t('Model'),
        accessorFn: (row) => resolveTaskModel(row)?.modelName ?? '',
        cell: ({ row }) => {
          const model = resolveTaskModel(row.original)
          if (!model) {
            return <span className='text-muted-foreground/60 text-xs'>-</span>
          }
          return (
            <ModelBadge
              modelName={model.modelName}
              actualModel={model.actualModel}
              providerHint={model.providerHint}
            />
          )
        },
        meta: { label: t('Model') },
      },
      {
        accessorKey: 'media_type',
        header: t('Media Type'),
        cell: ({ row }) => {
          const log = row.original
          const actionLabel = log.action
            ? t(taskActionMapper.getLabel(log.action))
            : ''
          return (
            <div className='flex min-w-0 flex-col items-start gap-0.5'>
              <TaskMediaBadges log={log} className='-ml-1.5' />
              {actionLabel ? (
                <span className='text-muted-foreground max-w-[140px] truncate text-[11px] leading-tight'>
                  {actionLabel}
                </span>
              ) : null}
            </div>
          )
        },
        size: 140,
      },
      {
        accessorKey: 'task_id',
        header: t('Task ID'),
        cell: ({ row }) => {
          const taskId = row.getValue('task_id') as string
          if (!taskId) {
            return <span className='text-muted-foreground/60 text-xs'>-</span>
          }
          return (
            <div className='flex max-w-[170px] items-center'>
              <StatusBadge
                label={taskId}
                copyText={taskId}
                variant='neutral'
                size='sm'
                className='border-border/60 bg-muted/30 !text-foreground max-w-full truncate rounded-md border px-1.5 py-0.5 font-mono'
              />
            </div>
          )
        },
        meta: { mobileTitle: true },
      },
      createDurationColumn<TaskLog>({
        submitTimeKey: 'submit_time',
        finishTimeKey: 'finish_time',
        unit: 'seconds',
        headerLabel: t('Duration'),
        warningThresholdSec: 300,
      }),
      {
        accessorKey: 'status',
        header: t('Status'),
        cell: ({ row }) => {
          const status = row.getValue('status') as string
          return (
            <StatusBadge
              label={t(
                taskStatusMapper.getLabel(status, status || 'Submitting')
              )}
              variant={taskStatusMapper.getVariant(status)}
              size='sm'
              copyable={false}
              className='-ml-1.5'
            />
          )
        },
      },
      createProgressColumn<TaskLog>({ headerLabel: t('Progress') }),
      {
        id: 'artifacts',
        header: t('Artifacts'),
        cell: ({ row }) => (
          <TaskArtifactsCell
            key={`${row.original.source || 'task'}:${row.original.id}:${row.original.task_id}`}
            log={row.original}
          />
        ),
        size: 120,
        maxSize: 140,
      },
      {
        accessorKey: 'fail_reason',
        header: t('Details'),
        cell: ({ row }) => (
          <TaskDetailsCell
            key={`${row.original.source || 'task'}:${row.original.id}:${row.original.task_id}`}
            log={row.original}
            isAdmin={isAdmin}
            isRoot={isRoot}
          />
        ),
        size: 220,
        maxSize: 240,
      }
    )

    return columns
  }, [t, isAdmin, isRoot])
}
