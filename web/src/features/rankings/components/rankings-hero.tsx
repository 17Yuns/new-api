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
import { Activity, Crown, Layers } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { getLobeIcon } from '@/lib/lobe-icon'
import { cn } from '@/lib/utils'

import { formatShare, formatTokens } from '../lib/format'
import type { RankingPeriod, RankingsSnapshot } from '../types'
import { ModelLink, VendorLink } from './entity-links'
import { GrowthText } from './growth-text'

const PERIODS: { id: RankingPeriod; labelKey: string }[] = [
  { id: 'today', labelKey: 'Today' },
  { id: 'week', labelKey: 'Week' },
  { id: 'month', labelKey: 'Month' },
  { id: 'year', labelKey: 'Year' },
]

type RankingsHeroProps = {
  period: RankingPeriod
  onPeriodChange: (period: RankingPeriod) => void
  snapshot?: RankingsSnapshot
}

/**
 * Editorial hero header with capsule period switcher and optional 3-card
 * snapshot KPI strip matching the Model Square visual language.
 */
export function RankingsHero(props: RankingsHeroProps) {
  const { t } = useTranslation()
  const models = props.snapshot?.models ?? []
  const vendors = props.snapshot?.vendors ?? []
  const totalTokens = models.reduce((sum, row) => sum + row.total_tokens, 0)
  const topModel = models[0]
  const topVendor = vendors[0]

  return (
    <section className='space-y-6'>
      <div className='flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between'>
        <div className='space-y-2'>
          <h1 className='text-foreground font-serif text-3xl leading-[1.12] font-medium tracking-[-0.025em] sm:text-4xl'>
            {t('Rankings')}
          </h1>
          <p className='text-muted-foreground max-w-2xl text-sm leading-relaxed sm:text-[15px]'>
            {t(
              'Discover the most-used models and rising vendors on the platform, updated from live usage data.'
            )}
          </p>
        </div>

        {/* Recessed capsule period switcher matching Model Square controls. */}
        <div
          role='tablist'
          aria-label={t('Period')}
          className='border-border/60 bg-muted/45 inline-flex w-fit shrink-0 items-center gap-0.5 rounded-xl border p-1'
        >
          {PERIODS.map((p) => {
            const isActive = props.period === p.id
            return (
              <button
                key={p.id}
                role='tab'
                type='button'
                aria-selected={isActive}
                onClick={() => props.onPeriodChange(p.id)}
                className={cn(
                  'focus-visible:ring-ring/40 h-7.5 rounded-lg px-3.5 text-xs font-medium transition-all focus-visible:ring-2 focus-visible:outline-none',
                  isActive
                    ? 'bg-background text-foreground ring-border/70 shadow-2xs ring-1'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {t(p.labelKey)}
              </button>
            )
          })}
        </div>
      </div>

      {props.snapshot && (
        <div className='grid grid-cols-1 gap-3.5 sm:grid-cols-3 sm:gap-4'>
          {/* Total volume card */}
          <div className='border-border/80 bg-card flex flex-col justify-between gap-3 rounded-2xl border p-4 shadow-[0_1px_2px_rgba(20,20,19,0.035),0_4px_12px_-6px_rgba(20,20,19,0.04)] sm:p-5 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]'>
            <div className='flex items-center justify-between gap-2'>
              <span className='text-muted-foreground text-xs font-medium'>
                {t('Total Tokens')}
              </span>
              <span className='bg-muted/65 text-muted-foreground flex size-7 items-center justify-center rounded-lg'>
                <Activity className='size-3.5' aria-hidden='true' />
              </span>
            </div>
            <div>
              <div className='text-foreground font-mono text-2xl leading-tight font-semibold tracking-[-0.03em] tabular-nums sm:text-[26px]'>
                {formatTokens(totalTokens)}
              </div>
              <p className='text-muted-foreground/80 mt-1.5 flex items-center gap-1.5 text-xs tabular-nums'>
                <span>
                  {t('Active models')} {models.length}
                </span>
                <span aria-hidden='true' className='opacity-40'>
                  ·
                </span>
                <span>
                  {t('Vendors')} {vendors.length}
                </span>
              </p>
            </div>
          </div>

          {/* Top model card */}
          <div className='border-border/80 bg-card flex flex-col justify-between gap-3 rounded-2xl border p-4 shadow-[0_1px_2px_rgba(20,20,19,0.035),0_4px_12px_-6px_rgba(20,20,19,0.04)] sm:p-5 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]'>
            <div className='flex items-center justify-between gap-2'>
              <span className='text-muted-foreground text-xs font-medium'>
                {t('Top model')}
              </span>
              <span className='inline-flex items-center gap-1 rounded-full bg-amber-500/12 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-700 ring-1 ring-amber-500/25 ring-inset dark:bg-amber-500/18 dark:text-amber-300'>
                <Crown className='size-3' aria-hidden='true' />
                #1
              </span>
            </div>
            {topModel ? (
              <div className='flex items-center gap-3'>
                <span
                  aria-hidden='true'
                  className='border-border/70 from-background to-muted/45 dark:from-muted/45 dark:to-muted/20 flex size-10 shrink-0 items-center justify-center rounded-xl border bg-gradient-to-b shadow-[0_1px_2px_rgba(20,20,19,0.04)] dark:shadow-none'
                >
                  {getLobeIcon(topModel.vendor_icon, 20)}
                </span>
                <div className='min-w-0 flex-1'>
                  <ModelLink
                    modelName={topModel.model_name}
                    className='text-foreground block truncate font-sans text-[15px] leading-snug font-semibold tracking-[-0.015em]'
                  >
                    {topModel.model_name}
                  </ModelLink>
                  <div className='mt-1 flex flex-wrap items-center gap-2 text-xs'>
                    <span className='text-muted-foreground font-mono tabular-nums'>
                      {formatShare(topModel.share)}
                    </span>
                    <GrowthText value={topModel.growth_pct} pill />
                  </div>
                </div>
              </div>
            ) : (
              <div className='text-muted-foreground/70 text-sm'>—</div>
            )}
          </div>

          {/* Leading vendor card */}
          <div className='border-border/80 bg-card flex flex-col justify-between gap-3 rounded-2xl border p-4 shadow-[0_1px_2px_rgba(20,20,19,0.035),0_4px_12px_-6px_rgba(20,20,19,0.04)] sm:p-5 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]'>
            <div className='flex items-center justify-between gap-2'>
              <span className='text-muted-foreground text-xs font-medium'>
                {t('By model author')}
              </span>
              <span className='bg-chart-1/12 text-chart-1 ring-chart-1/25 inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ring-1 ring-inset'>
                <Layers className='size-3' aria-hidden='true' />
                #1
              </span>
            </div>
            {topVendor ? (
              <div className='flex items-center gap-3'>
                <span
                  aria-hidden='true'
                  className='border-border/70 from-background to-muted/45 dark:from-muted/45 dark:to-muted/20 flex size-10 shrink-0 items-center justify-center rounded-xl border bg-gradient-to-b shadow-[0_1px_2px_rgba(20,20,19,0.04)] dark:shadow-none'
                >
                  {getLobeIcon(topVendor.vendor_icon, 20)}
                </span>
                <div className='min-w-0 flex-1'>
                  <VendorLink
                    vendor={topVendor.vendor}
                    className='text-foreground block truncate font-sans text-[15px] leading-snug font-semibold tracking-[-0.015em]'
                  >
                    {topVendor.vendor}
                  </VendorLink>
                  <div className='mt-1 flex flex-wrap items-center gap-2 text-xs'>
                    <span className='text-foreground/85 font-mono font-medium tabular-nums'>
                      {formatShare(topVendor.share)}
                    </span>
                    <span
                      aria-hidden='true'
                      className='text-muted-foreground/40'
                    >
                      ·
                    </span>
                    <span className='text-muted-foreground font-mono tabular-nums'>
                      {formatTokens(topVendor.total_tokens)}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className='text-muted-foreground/70 text-sm'>—</div>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
