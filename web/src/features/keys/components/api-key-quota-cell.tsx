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
import { useTranslation } from 'react-i18next'

import { QuotaDetailsPopover } from '@/components/quota-details-popover'
import { toIntlLocale } from '@/i18n/languages'
import { formatQuotaWithCurrency, getCurrencyDisplay } from '@/lib/currency'
import { cn } from '@/lib/utils'
import { useSystemConfigStore } from '@/stores/system-config-store'

import { API_KEY_STATUS } from '../constants'
import type { ApiKey } from '../types'

const RING_SIZE = 16
const RING_CENTER = RING_SIZE / 2
const RING_RADIUS = 6
const RING_STROKE_WIDTH = 2.25
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

type ApiKeyQuotaCellProps = {
  apiKey: ApiKey
  now: number
  variant?: 'table' | 'card'
}

export function ApiKeyQuotaCell(props: ApiKeyQuotaCellProps) {
  const { t, i18n } = useTranslation()
  useSystemConfigStore((state) => state.config.currency)
  const { meta: currency } = getCurrencyDisplay()
  const quotaUnit = currency.kind === 'tokens' ? t('Tokens') : currency.symbol
  const used = props.apiKey.used_quota
  const remaining = props.apiKey.remain_quota
  const total = used + remaining
  const hasProgress = !props.apiKey.unlimited_quota && total > 0
  let percentage = 0
  if (props.apiKey.unlimited_quota) {
    percentage = 100
  } else if (hasProgress) {
    percentage = Math.min(100, Math.max(0, (remaining / total) * 100))
  }
  const roundedPercentage = Math.round(percentage)
  const formattedUsed = formatQuotaWithCurrency(used)
  const formattedRemaining = formatQuotaWithCurrency(remaining)
  const formattedTotal = formatQuotaWithCurrency(total)
  const formattedPercentage = new Intl.NumberFormat(
    toIntlLocale(i18n.resolvedLanguage || i18n.language),
    { maximumFractionDigits: 1 }
  ).format(percentage)
  const isInactive =
    props.apiKey.status !== API_KEY_STATUS.ENABLED ||
    (!props.apiKey.unlimited_quota && remaining <= 0) ||
    (props.apiKey.expired_time !== -1 &&
      props.apiKey.expired_time * 1000 <= props.now)
  let progressColor = 'text-emerald-500'
  let pillStyle =
    'border-emerald-500/20 bg-emerald-500/[0.07] text-emerald-700 dark:text-emerald-400'
  if (isInactive) {
    progressColor = 'text-muted-foreground/60'
    pillStyle = 'border-border/80 bg-muted/60 text-muted-foreground'
  } else if (!props.apiKey.unlimited_quota && percentage <= 10) {
    progressColor = 'text-rose-500'
    pillStyle =
      'border-rose-500/25 bg-rose-500/[0.08] text-rose-600 dark:text-rose-400'
  } else if (!props.apiKey.unlimited_quota && percentage <= 30) {
    progressColor = 'text-amber-500'
    pillStyle =
      'border-amber-500/25 bg-amber-500/[0.08] text-amber-700 dark:text-amber-400'
  }
  const dashOffset = RING_CIRCUMFERENCE * (1 - percentage / 100)
  const usageDescription = `${t('Used amount')} ${formattedUsed}`
  const remainingDescription = hasProgress
    ? `${t('Remaining')} ${formattedRemaining}; ${t('Remaining percentage')} ${formattedPercentage}%`
    : `${t('Remaining')} ${formattedRemaining}`
  const triggerLabel = props.apiKey.unlimited_quota
    ? `${t('Limit')} ${t('Unlimited')}; ${usageDescription}`
    : `${t('Limit')} ${formattedTotal}; ${remainingDescription}; ${usageDescription}`
  const popoverTitle =
    currency.kind === 'tokens' ? `${t('Quota')} (${quotaUnit})` : t('Quota')

  const details = []
  if (!props.apiKey.unlimited_quota) {
    details.push({ label: t('Current total quota'), value: formattedTotal })
    details.push({ label: t('Remaining'), value: formattedRemaining })
  }
  details.push({ label: t('Used amount'), value: formattedUsed })
  if (hasProgress) {
    details.push({
      label: t('Remaining percentage'),
      value: `${formattedPercentage}%`,
    })
  }

  const ringSvg = (
    <svg
      aria-hidden='true'
      viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
      className='size-3.5 -rotate-90'
    >
      <circle
        cx={RING_CENTER}
        cy={RING_CENTER}
        r={RING_RADIUS}
        fill='none'
        stroke='currentColor'
        strokeWidth={RING_STROKE_WIDTH}
        opacity={0.22}
      />
      {percentage > 0 && (
        <circle
          cx={RING_CENTER}
          cy={RING_CENTER}
          r={RING_RADIUS}
          fill='none'
          stroke='currentColor'
          strokeWidth={RING_STROKE_WIDTH}
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
          strokeLinecap='round'
          className='transition-[stroke-dashoffset] duration-300'
        />
      )}
    </svg>
  )

  const ringPill = (
    <span
      data-slot='api-key-quota-ring'
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs leading-none font-medium tabular-nums',
        pillStyle
      )}
    >
      {props.apiKey.unlimited_quota ? (
        <span
          aria-hidden='true'
          className={cn(
            'inline-flex size-3.5 shrink-0 items-center justify-center',
            progressColor
          )}
        >
          {ringSvg}
        </span>
      ) : (
        <span
          role='progressbar'
          aria-label={t('Remaining percentage')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percentage * 10) / 10}
          className={cn(
            'inline-flex size-3.5 shrink-0 items-center justify-center',
            progressColor
          )}
        >
          {ringSvg}
        </span>
      )}
      <span>{roundedPercentage}%</span>
    </span>
  )

  return (
    <QuotaDetailsPopover
      title={popoverTitle}
      triggerLabel={
        props.variant === 'card'
          ? `${popoverTitle}; ${triggerLabel}`
          : triggerLabel
      }
      details={details}
      description={
        props.apiKey.unlimited_quota
          ? t(
              'This API key has no quota limit. Requests still require available wallet or subscription quota.'
            )
          : t(
              'Total = used + remaining. It is not an initial allocation or a periodic budget; changing the remaining quota changes the total and percentage.'
            )
      }
      className={props.variant === 'card' ? 'w-full' : 'max-w-44'}
      triggerClassName={props.variant === 'card' ? 'py-0' : undefined}
    >
      {props.variant === 'card' ? (
        <span
          data-slot='api-key-quota-values'
          className='flex w-full min-w-0 items-center justify-between gap-3'
        >
          <span className='grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2 gap-y-1 text-sm'>
            <span className='text-muted-foreground'>{t('Limit')}</span>
            <span
              className={cn(
                'min-w-0 truncate text-right text-sm leading-5 font-medium',
                !props.apiKey.unlimited_quota && 'tabular-nums'
              )}
            >
              {props.apiKey.unlimited_quota ? t('Unlimited') : formattedTotal}
            </span>
            {props.apiKey.unlimited_quota ? (
              <>
                <span className='text-muted-foreground'>
                  {t('Used amount')}
                </span>
                <span className='text-muted-foreground min-w-0 truncate text-right text-sm leading-5 font-normal tabular-nums'>
                  {formattedUsed}
                </span>
              </>
            ) : (
              <>
                <span className='text-muted-foreground'>{t('Remaining')}</span>
                <span
                  className={cn(
                    'text-muted-foreground min-w-0 truncate text-right text-sm leading-5 font-normal tabular-nums',
                    remaining < 0 && 'text-destructive'
                  )}
                >
                  {formattedRemaining}
                </span>
              </>
            )}
          </span>
          {ringPill}
        </span>
      ) : (
        <span
          data-slot='api-key-quota-values'
          className='flex w-full min-w-0 items-center gap-2.5'
        >
          <span className='flex min-w-24 flex-1 flex-col gap-0.5'>
            <span className='flex min-w-0 items-baseline gap-1.5 leading-5'>
              <span className='text-muted-foreground shrink-0 text-xs'>
                {t('Limit')}
              </span>
              <span
                className={cn(
                  'text-foreground min-w-0 truncate text-[13px] font-medium',
                  !props.apiKey.unlimited_quota && 'tabular-nums'
                )}
              >
                {props.apiKey.unlimited_quota ? t('Unlimited') : formattedTotal}
              </span>
            </span>
            {props.apiKey.unlimited_quota ? (
              <span className='text-muted-foreground flex min-w-0 items-baseline gap-1.5 text-xs leading-4'>
                <span className='shrink-0'>{t('Used amount')}</span>
                <span className='min-w-0 truncate tabular-nums'>
                  {formattedUsed}
                </span>
              </span>
            ) : (
              <span className='text-muted-foreground flex min-w-0 items-baseline gap-1.5 text-xs leading-4'>
                <span className='shrink-0'>{t('Remaining')}</span>
                <span
                  className={cn(
                    'min-w-0 truncate tabular-nums',
                    remaining < 0 && 'text-destructive font-medium'
                  )}
                >
                  {formattedRemaining}
                </span>
              </span>
            )}
          </span>
          {ringPill}
        </span>
      )}
    </QuotaDetailsPopover>
  )
}
