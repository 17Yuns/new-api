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
import { Brain, Infinity as InfinityIcon, Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { StatusBadge } from '@/components/status-badge'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

import { formatReasoningDisplay, formatReasoningModeLabel } from '../lib/format'
import type { LogReasoningInfo } from '../types'

function ReasoningIcon(props: { mode?: string; effort?: string }) {
  const mode = props.mode?.trim().toLowerCase() || ''
  const effort = props.effort?.trim().toLowerCase() || ''
  if (mode === 'persistent' || effort === 'persistent') {
    return (
      <InfinityIcon
        className='size-3.5 shrink-0 opacity-85'
        aria-hidden='true'
      />
    )
  }
  if (mode === 'ultra' || effort === 'ultra') {
    return (
      <Sparkles className='size-3 shrink-0 opacity-85' aria-hidden='true' />
    )
  }
  return <Brain className='size-3 shrink-0 opacity-80' aria-hidden='true' />
}

function getReasoningToneClass(info: LogReasoningInfo): string {
  const mode = info.mode?.trim().toLowerCase() || ''
  const effort = info.effort?.trim().toLowerCase() || ''
  const budget =
    typeof info.budget_tokens === 'number' &&
    Number.isFinite(info.budget_tokens)
      ? info.budget_tokens
      : undefined

  if (mode === 'disabled' || effort === 'none' || budget === 0) {
    return 'border-border/70 bg-muted/60 text-muted-foreground'
  }
  if (mode === 'persistent' || effort === 'persistent') {
    return 'border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
  }
  if (mode === 'ultra' || effort === 'ultra') {
    return 'border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-300'
  }
  if (effort === 'max') {
    return 'border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300'
  }
  if (effort === 'xhigh' || (budget != null && budget >= 24000)) {
    return 'border-violet-500/25 bg-violet-500/10 text-violet-700 dark:text-violet-300'
  }
  if (effort === 'high' || (budget != null && budget >= 12000)) {
    return 'border-orange-500/25 bg-orange-500/10 text-orange-700 dark:text-orange-300'
  }
  if (effort === 'medium' || (budget != null && budget >= 4000)) {
    return 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300'
  }
  if (effort === 'minimal') {
    return 'border-teal-500/25 bg-teal-500/10 text-teal-700 dark:text-teal-300'
  }
  if (effort === 'low' || (budget != null && budget > 0)) {
    return 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
  }
  if (mode === 'pro') {
    return 'border-indigo-500/25 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
  }
  return 'border-sky-500/25 bg-sky-500/10 text-sky-700 dark:text-sky-300'
}

interface ReasoningBadgeProps {
  reasoningInfo?: LogReasoningInfo | null
  disableTooltip?: boolean
  className?: string
}

export function ReasoningBadge(props: ReasoningBadgeProps) {
  const { t } = useTranslation()
  const info = props.reasoningInfo
  const label = formatReasoningDisplay(info ?? null, t)

  if (!info || !label) {
    return <span className='text-muted-foreground/50 text-xs'>—</span>
  }

  const modeLabel = formatReasoningModeLabel(info.mode, t)
  const budget =
    typeof info.budget_tokens === 'number' &&
    Number.isFinite(info.budget_tokens)
      ? info.budget_tokens
      : undefined

  const badge = (
    <StatusBadge
      copyable={false}
      size='sm'
      showDot={false}
      className={cn(
        'h-6 max-w-[168px] gap-1 rounded-md border px-2 font-medium whitespace-nowrap',
        getReasoningToneClass(info),
        props.className
      )}
    >
      <span className='flex min-w-0 items-center gap-1'>
        <ReasoningIcon mode={info.mode} effort={info.effort} />
        <span className='truncate'>{label}</span>
      </span>
    </StatusBadge>
  )

  if (props.disableTooltip) {
    return badge
  }

  return (
    <TooltipProvider delay={250}>
      <Tooltip>
        <TooltipTrigger render={<div className='inline-flex max-w-full' />}>
          {badge}
        </TooltipTrigger>
        <TooltipContent side='top' className='max-w-xs space-y-1 text-xs'>
          <p className='font-medium'>
            {t('Reasoning Effort')}: {label}
          </p>
          {modeLabel && (
            <p className='text-muted-foreground'>
              {t('Mode')}: {modeLabel}
            </p>
          )}
          {info.deadline && (
            <p className='text-muted-foreground font-mono'>
              {t('Deadline')}: {info.deadline}
            </p>
          )}
          {info.effort && (
            <p className='text-muted-foreground font-mono'>
              effort: {info.effort}
            </p>
          )}
          {budget != null && budget > 0 && (
            <p className='text-muted-foreground font-mono'>
              {t('Thinking Budget')}: {budget.toLocaleString()} {t('Tokens')}
            </p>
          )}
          {info.source && (
            <p className='text-muted-foreground font-mono'>{info.source}</p>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
