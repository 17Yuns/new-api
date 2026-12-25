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
import { Clock, History, KeyRound, Pencil, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { DataTableRowActionMenu } from '@/components/data-table/core/row-action-menu'
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

import type { AccessTokenItem as AccessToken } from '../api'

const VISIBLE_RESOURCE_BADGES = 3

interface AccessTokenItemProps {
  token: AccessToken
  /** Label keys of the catalog resources, keyed by resource. */
  resourceLabels: ReadonlyMap<string, string>
  formatTime: (seconds: number) => string
  now: number
  disabled: boolean
  /** False while the permission catalog needed for editing is unavailable. */
  canEdit: boolean
  variant?: 'card' | 'page'
  onEdit: (token: AccessToken) => void
  onShowRecords?: (token: AccessToken) => void
  onRevoke: (token: AccessToken) => void
}

export function AccessTokenItem(props: AccessTokenItemProps) {
  const { t } = useTranslation()
  const token = props.token
  const isNeverExpires = token.expires_at === 0
  const isExpired = !isNeverExpires && token.expires_at * 1000 <= props.now
  const resources = [
    ...new Set(token.scopes.map((scope) => scope.split(':', 1)[0])),
  ]
  // Resources the catalog no longer offers are only counted, never shown by key.
  const labels = resources.flatMap((resource) => {
    const label = props.resourceLabels.get(resource)
    return label ? [t(label)] : []
  })
  const hiddenCount =
    resources.length - Math.min(labels.length, VISIBLE_RESOURCE_BADGES)

  let expiryBadgeClass =
    'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
  let expiryDotClass = 'bg-emerald-500'
  let expiryText = t('Expires {{time}}', {
    time: props.formatTime(token.expires_at),
  })
  if (isNeverExpires) {
    expiryBadgeClass =
      'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300'
    expiryDotClass = 'bg-amber-500'
    expiryText = t('Never expires')
  } else if (isExpired) {
    expiryBadgeClass =
      'border-destructive/20 bg-destructive/10 text-destructive'
    expiryDotClass = 'bg-destructive'
    expiryText = t('Expired')
  }

  let lastUsed = t('Never used')
  if (token.last_used_at) {
    lastUsed = t('Last used {{time}}', {
      time: props.formatTime(token.last_used_at),
    })
    if (token.last_used_ip) lastUsed += ` · ${token.last_used_ip}`
  }

  return (
    <div
      className={cn(
        'flex items-start gap-3 transition-colors',
        props.variant === 'page' ? 'hover:bg-muted/30 px-4 py-3.5' : 'py-3',
        isExpired && 'opacity-75'
      )}
    >
      <span
        className={cn(
          'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border',
          isExpired
            ? 'border-destructive/20 bg-destructive/10 text-destructive'
            : 'border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
        )}
        aria-hidden='true'
      >
        {isExpired ? (
          <Clock className='size-4' />
        ) : (
          <KeyRound className='size-4' />
        )}
      </span>

      <div className='min-w-0 flex-1 space-y-2'>
        <div className='flex flex-wrap items-center gap-2'>
          <p className='text-foreground text-[14px] leading-snug font-semibold break-all'>
            {token.name}
          </p>
          <code className='bg-muted/55 border-border/75 text-muted-foreground rounded-md border px-2 py-0.5 font-mono text-[11.5px]'>
            nap_…{token.token_hint}
          </code>
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
              expiryBadgeClass
            )}
          >
            <span
              className={cn('size-1.5 shrink-0 rounded-full', expiryDotClass)}
              aria-hidden='true'
            />
            <span>{expiryText}</span>
          </span>
        </div>

        <div className='flex flex-wrap items-center gap-1.5'>
          {labels.slice(0, VISIBLE_RESOURCE_BADGES).map((label) => (
            <span
              key={label}
              className='inline-flex items-center rounded-md border border-sky-500/20 bg-sky-500/[0.07] px-2 py-0.5 text-[11.5px] font-medium text-sky-700 dark:border-sky-400/20 dark:bg-sky-500/[0.12] dark:text-sky-300'
            >
              {label}
            </span>
          ))}
          {hiddenCount > 0 && (
            <span className='border-border/80 bg-muted/60 text-muted-foreground inline-flex items-center rounded-md border px-2 py-0.5 text-[11.5px] font-medium tabular-nums'>
              +{hiddenCount}
            </span>
          )}
        </div>

        <p className='text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs'>
          <span>
            {t('Created {{time}}', {
              time: props.formatTime(token.created_at),
            })}
          </span>
          <span aria-hidden='true' className='text-border'>
            ·
          </span>
          <span className='break-all'>{lastUsed}</span>
        </p>
      </div>

      <DataTableRowActionMenu ariaLabel={t('Open menu')}>
        <DropdownMenuItem
          disabled={props.disabled || !props.canEdit}
          onClick={() => props.onEdit(token)}
        >
          {t('Edit')}
          <DropdownMenuShortcut>
            <Pencil size={16} />
          </DropdownMenuShortcut>
        </DropdownMenuItem>
        {props.onShowRecords && (
          <DropdownMenuItem onClick={() => props.onShowRecords?.(token)}>
            {t('Access records')}
            <DropdownMenuShortcut>
              <History size={16} />
            </DropdownMenuShortcut>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={props.disabled}
          className='text-destructive focus:text-destructive'
          onClick={() => props.onRevoke(token)}
        >
          {t('Revoke')}
          <DropdownMenuShortcut>
            <Trash2 size={16} />
          </DropdownMenuShortcut>
        </DropdownMenuItem>
      </DataTableRowActionMenu>
    </div>
  )
}
