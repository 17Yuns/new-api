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
import {
  ArrowDownRight,
  ArrowUpRight,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { getLobeIcon } from '@/lib/lobe-icon'
import { cn } from '@/lib/utils'

import type { RankingMover } from '../types'
import { ModelLink, VendorLink } from './entity-links'
import { GrowthText } from './growth-text'

type PulseSectionProps = {
  movers: RankingMover[]
  droppers: RankingMover[]
}

/**
 * Rank movement panel: gainers and losers calculated from the previous period.
 */
export function PulseSection(props: PulseSectionProps) {
  const { t } = useTranslation()

  return (
    <section className='grid grid-cols-1 gap-4 lg:grid-cols-2'>
      <PulseCard
        title={t('Trending up')}
        description={t('Models climbing the leaderboard')}
        icon={
          <span className='flex size-7 items-center justify-center rounded-lg bg-emerald-500/12 text-emerald-600 dark:bg-emerald-500/18 dark:text-emerald-400'>
            <TrendingUp className='size-3.5' aria-hidden='true' />
          </span>
        }
      >
        {props.movers.length === 0 ? (
          <PulseEmpty label={t('No notable climbers right now')} />
        ) : (
          <ul className='space-y-1'>
            {props.movers.map((row) => (
              <MoverRow key={row.model_name} row={row} intent='up' />
            ))}
          </ul>
        )}
      </PulseCard>

      <PulseCard
        title={t('Trending down')}
        description={t('Models losing positions')}
        icon={
          <span className='flex size-7 items-center justify-center rounded-lg bg-rose-500/12 text-rose-600 dark:bg-rose-500/18 dark:text-rose-400'>
            <TrendingDown className='size-3.5' aria-hidden='true' />
          </span>
        }
      >
        {props.droppers.length === 0 ? (
          <PulseEmpty label={t('No notable drops right now')} />
        ) : (
          <ul className='space-y-1'>
            {props.droppers.map((row) => (
              <MoverRow key={row.model_name} row={row} intent='down' />
            ))}
          </ul>
        )}
      </PulseCard>
    </section>
  )
}

function PulseCard(props: {
  title: string
  description: string
  icon: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className='border-border/80 bg-card overflow-hidden rounded-2xl border shadow-[0_1px_2px_rgba(20,20,19,0.035),0_4px_12px_-6px_rgba(20,20,19,0.04)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]'>
      <header className='border-border/60 flex items-center gap-3 border-b px-5 py-3.5'>
        {props.icon}
        <div className='min-w-0 flex-1'>
          <h3 className='text-foreground text-sm font-semibold tracking-[-0.01em]'>
            {props.title}
          </h3>
          <p className='text-muted-foreground/80 mt-0.5 text-xs'>
            {props.description}
          </p>
        </div>
      </header>
      <div className='p-3'>{props.children}</div>
    </div>
  )
}

function PulseEmpty(props: { label: string }) {
  return (
    <div className='text-muted-foreground/75 px-4 py-6 text-center text-xs'>
      {props.label}
    </div>
  )
}

function MoverRow(props: { row: RankingMover; intent: 'up' | 'down' }) {
  return (
    <li className='hover:bg-muted/40 flex items-center gap-3 rounded-xl px-2.5 py-2 transition-colors'>
      <span
        aria-hidden='true'
        className='border-border/70 from-background to-muted/45 dark:from-muted/45 dark:to-muted/20 flex size-9 shrink-0 items-center justify-center rounded-xl border bg-gradient-to-b shadow-[0_1px_2px_rgba(20,20,19,0.04)] dark:shadow-none'
      >
        {getLobeIcon(props.row.vendor_icon, 19)}
      </span>
      <div className='min-w-0 flex-1'>
        <ModelLink
          modelName={props.row.model_name}
          className='text-foreground block truncate font-sans text-[13.5px] font-semibold tracking-[-0.01em]'
        >
          {props.row.model_name}
        </ModelLink>
        <div className='text-muted-foreground mt-0.5 flex items-center gap-1.5 text-[11.5px]'>
          <span className='font-mono tabular-nums'>
            #{props.row.current_rank}
          </span>
          <span aria-hidden='true' className='opacity-40'>
            ·
          </span>
          <VendorLink vendor={props.row.vendor} className='truncate'>
            {props.row.vendor}
          </VendorLink>
        </div>
      </div>
      <div className='flex shrink-0 items-center gap-2'>
        <GrowthText
          value={props.row.growth_pct}
          className='hidden text-xs sm:inline'
        />
        <span
          className={cn(
            'inline-flex shrink-0 items-center gap-0.5 rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums ring-1 ring-inset',
            props.intent === 'up'
              ? 'bg-emerald-500/12 text-emerald-700 ring-emerald-500/25 dark:bg-emerald-500/18 dark:text-emerald-300'
              : 'bg-rose-500/12 text-rose-700 ring-rose-500/25 dark:bg-rose-500/18 dark:text-rose-300'
          )}
        >
          {props.intent === 'up' ? (
            <ArrowUpRight className='size-3.5' aria-hidden='true' />
          ) : (
            <ArrowDownRight className='size-3.5' aria-hidden='true' />
          )}
          {Math.abs(props.row.rank_delta)}
        </span>
      </div>
    </li>
  )
}
