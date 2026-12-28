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
import { CheckCircle2, Sparkles, TrendingUp } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { UserGroupBadge } from '@/components/user-group-badge'
import { toIntlLocale } from '@/i18n/languages'
import { formatCurrencyFromUSD } from '@/lib/currency'
import { formatNumber } from '@/lib/format'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useSystemConfigStore } from '@/stores/system-config-store'

import { getSelfGroupPromotion } from '../api'
import type { GroupPromotionMetrics, GroupPromotionTierStatus } from '../types'

interface GroupPromotionCardProps {
  onPromoted?: () => void
}

type ConditionItem = {
  id: string
  label: string
  currentText: string
  targetText: string
  percent: number
  met: boolean
}

function buildConditionItems(
  tier: GroupPromotionTierStatus,
  metrics: GroupPromotionMetrics,
  locale: string | undefined,
  t: (key: string) => string
): ConditionItem[] {
  const rule = tier.auto_promote
  if (!rule) return []
  const items: ConditionItem[] = []

  if (rule.min_used_quota && rule.min_used_quota > 0) {
    const current = Math.max(0, metrics.used_quota_usd)
    const target = rule.min_used_quota
    items.push({
      id: 'used_quota',
      label: t('Cumulative spend'),
      currentText: formatCurrencyFromUSD(current, {
        locale,
        abbreviate: false,
      }),
      targetText: formatCurrencyFromUSD(target, {
        locale,
        abbreviate: false,
      }),
      percent: Math.min(100, Math.round((current / target) * 100)),
      met: current >= target,
    })
  }

  if (rule.min_topup_amount && rule.min_topup_amount > 0) {
    const current = Math.max(0, metrics.topup_amount)
    const target = rule.min_topup_amount
    items.push({
      id: 'topup_amount',
      label: t('Cumulative top-up'),
      currentText: formatCurrencyFromUSD(current, {
        locale,
        abbreviate: false,
      }),
      targetText: formatCurrencyFromUSD(target, {
        locale,
        abbreviate: false,
      }),
      percent: Math.min(100, Math.round((current / target) * 100)),
      met: current >= target,
    })
  }

  if (rule.min_request_count && rule.min_request_count > 0) {
    const current = Math.max(0, metrics.request_count)
    const target = rule.min_request_count
    items.push({
      id: 'request_count',
      label: t('Total requests'),
      currentText: formatNumber(current, locale),
      targetText: formatNumber(target, locale),
      percent: Math.min(100, Math.round((current / target) * 100)),
      met: current >= target,
    })
  }

  if (rule.min_aff_count && rule.min_aff_count > 0) {
    const current = Math.max(0, metrics.aff_count)
    const target = rule.min_aff_count
    items.push({
      id: 'aff_count',
      label: t('Invited users'),
      currentText: formatNumber(current, locale),
      targetText: formatNumber(target, locale),
      percent: Math.min(100, Math.round((current / target) * 100)),
      met: current >= target,
    })
  }

  return items
}

function renderTierHeaderMeta(params: {
  isCurrent: boolean
  qualified: boolean
  eligibleFromCurrent: boolean
  conditionCount: number
  matchAny: boolean
  t: (key: string) => string
}) {
  if (params.isCurrent) {
    return (
      <span className='text-success inline-flex items-center gap-1 text-xs font-medium'>
        <CheckCircle2 className='size-3.5' aria-hidden='true' />
        {params.t('Current tier')}
      </span>
    )
  }
  if (params.qualified && !params.eligibleFromCurrent) {
    return (
      <span className='text-muted-foreground inline-flex items-center gap-1 text-xs'>
        <Sparkles className='size-3' aria-hidden='true' />
        {params.t('Criteria met')}
      </span>
    )
  }
  if (params.conditionCount > 1) {
    return (
      <span className='text-muted-foreground text-[11px]'>
        {params.matchAny
          ? params.t('Meet any condition')
          : params.t('Meet all conditions')}
      </span>
    )
  }
  return null
}

export function GroupPromotionCard(props: GroupPromotionCardProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  // Subscribe to currency config changes so displayed thresholds track USD/CNY/CUSTOM/TOKENS.
  useSystemConfigStore((state) => state.config.currency)
  const promotedNotifiedRef = useRef(false)

  const promotionQuery = useQuery({
    queryKey: ['self-group-promotion'],
    queryFn: async () => {
      const response = await getSelfGroupPromotion()
      requireServerSuccess(response)
      return response.data ?? null
    },
    meta: { errorToast: false },
    retry: false,
  })

  const data = promotionQuery.data
  const onPromoted = props.onPromoted

  useEffect(() => {
    if (data?.promoted && !promotedNotifiedRef.current) {
      promotedNotifiedRef.current = true
      onPromoted?.()
    }
  }, [data?.promoted, onPromoted])

  if (!data || !data.tiers || data.tiers.length === 0) {
    return null
  }

  return (
    <Card data-card-hover='false' className='gap-0 overflow-hidden py-0'>
      <CardHeader className='border-b px-4 py-3.5 sm:px-5'>
        <div className='flex items-center justify-between gap-2'>
          <div className='flex min-w-0 items-center gap-2'>
            <TrendingUp
              className='text-primary size-4 shrink-0'
              aria-hidden='true'
            />
            <CardTitle className='truncate text-base'>
              {t('Membership Tier Progress')}
            </CardTitle>
          </div>
          {data.current_group && (
            <UserGroupBadge group={data.current_group} size='sm' />
          )}
        </div>
        <CardDescription>
          {t(
            'Your account automatically upgrades when you meet the criteria for a higher tier.'
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className='space-y-3 p-4 sm:p-5'>
        {data.tiers.map((tier) => {
          const isCurrent = tier.name === data.current_group
          const conditions = buildConditionItems(tier, data.metrics, locale, t)
          const matchAny = tier.auto_promote?.match_mode === 'any'

          return (
            <div
              key={tier.name}
              className='bg-muted/25 space-y-2.5 rounded-lg border p-3'
            >
              <div className='flex flex-wrap items-center justify-between gap-2'>
                <div className='flex min-w-0 items-center gap-2'>
                  <UserGroupBadge
                    group={tier.name}
                    badge={tier.badge ?? null}
                    size='sm'
                  />
                  {tier.discount_ratio !== 1 && (
                    <Badge
                      variant='outline'
                      className='h-5 rounded-full px-1.5 text-[11px] tabular-nums'
                    >
                      {formatNumber(tier.discount_ratio, locale)}x
                    </Badge>
                  )}
                </div>

                {renderTierHeaderMeta({
                  isCurrent,
                  qualified: tier.qualified,
                  eligibleFromCurrent: tier.eligible_from_current,
                  conditionCount: conditions.length,
                  matchAny,
                  t,
                })}
              </div>

              {tier.description && (
                <p className='text-muted-foreground text-xs'>
                  {tier.description}
                </p>
              )}

              {conditions.length > 0 && (
                <div className='space-y-2'>
                  {conditions.map((cond) => (
                    <div key={cond.id} className='space-y-1'>
                      <div className='flex items-center justify-between gap-2 text-xs'>
                        <span className='text-muted-foreground'>
                          {cond.label}
                        </span>
                        <span className='font-mono tabular-nums'>
                          <span
                            className={
                              cond.met ? 'text-success font-medium' : ''
                            }
                          >
                            {cond.currentText}
                          </span>
                          <span className='text-muted-foreground'>
                            {' '}
                            / {cond.targetText}
                          </span>
                        </span>
                      </div>
                      <Progress
                        value={cond.percent}
                        aria-label={cond.label}
                        className='gap-0'
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
