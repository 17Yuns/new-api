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
import { ChevronRight } from 'lucide-react'
import { memo, useMemo, type MouseEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card'
import { getLobeIcon } from '@/lib/lobe-icon'
import { resolveModelProvider } from '@/lib/model-provider'
import { cn } from '@/lib/utils'
import { useSystemConfigStore } from '@/stores/system-config-store'

import { DEFAULT_TOKEN_UNIT } from '../constants'
import { useBillingTime } from '../hooks/use-billing-time'
import {
  getCardExamplePrice,
  getDynamicDisplayGroupRatio,
  getDynamicPriceUnitLabelKey,
  getDynamicPricingSummary,
  isUnconfiguredTaskUsageModel,
} from '../lib/dynamic-price'
import { parseTags } from '../lib/filters'
import {
  formatCompactContext,
  formatCompactMultiplier,
  formatRatioBreakdown,
  getDiscountSavingsPercent,
  getDisplayGroupSelection,
  isTokenBasedModel,
} from '../lib/model-helpers'
import { withBasePricing } from '../lib/plugin-pricing'
import {
  formatFixedPrice,
  formatGroupPrice,
  formatPrice,
  formatRequestPrice,
} from '../lib/price'
import { taskPriceLabel, taskUsageUnitLabel } from '../lib/task-price-display'
import type { PricingModel, PriceType, TokenUnit } from '../types'
import { ModelBillingModeBadge } from './model-billing-mode-badge'
import { ModelPerfBadge, type ModelPerfBadgeData } from './model-perf-badge'

export interface ModelCardProps {
  model: PricingModel
  onClick: (modelName: string) => void
  priceRate?: number
  usdExchangeRate?: number
  tokenUnit?: TokenUnit
  showRechargePrice?: boolean
  selectedGroup?: string
  perf?: ModelPerfBadgeData
}

type VendorCardTheme = {
  surface: string
  accent: string
  iconBox: string
}

function getVendorCardTheme(vendorKey?: string): VendorCardTheme {
  const key = (vendorKey || '').toLowerCase()
  if (key.includes('anthropic') || key.includes('claude')) {
    return {
      surface:
        'bg-gradient-to-br from-orange-500/[0.055] via-card via-45% to-card dark:from-orange-500/[0.11]',
      accent: 'from-orange-500/75 via-amber-500/45 to-transparent',
      iconBox:
        'border-orange-500/20 bg-orange-500/[0.08] dark:border-orange-400/25 dark:bg-orange-500/[0.14]',
    }
  }
  if (key.includes('openai') || key.includes('gpt') || key.includes('sora')) {
    return {
      surface:
        'bg-gradient-to-br from-emerald-500/[0.05] via-card via-45% to-card dark:from-emerald-500/[0.10]',
      accent: 'from-emerald-500/70 via-teal-500/40 to-transparent',
      iconBox:
        'border-emerald-500/20 bg-emerald-500/[0.08] dark:border-emerald-400/25 dark:bg-emerald-500/[0.14]',
    }
  }
  if (key.includes('google') || key.includes('gemini') || key.includes('veo')) {
    return {
      surface:
        'bg-gradient-to-br from-sky-500/[0.055] via-card via-45% to-card dark:from-sky-500/[0.11]',
      accent: 'from-sky-500/75 via-blue-500/40 to-transparent',
      iconBox:
        'border-sky-500/20 bg-sky-500/[0.08] dark:border-sky-400/25 dark:bg-sky-500/[0.14]',
    }
  }
  if (key.includes('deepseek')) {
    return {
      surface:
        'bg-gradient-to-br from-indigo-500/[0.055] via-card via-45% to-card dark:from-indigo-500/[0.11]',
      accent: 'from-indigo-500/75 via-blue-500/40 to-transparent',
      iconBox:
        'border-indigo-500/20 bg-indigo-500/[0.08] dark:border-indigo-400/25 dark:bg-indigo-500/[0.14]',
    }
  }
  if (key.includes('qwen') || key.includes('wan') || key.includes('alibaba')) {
    return {
      surface:
        'bg-gradient-to-br from-violet-500/[0.055] via-card via-45% to-card dark:from-violet-500/[0.11]',
      accent: 'from-violet-500/75 via-purple-500/40 to-transparent',
      iconBox:
        'border-violet-500/20 bg-violet-500/[0.08] dark:border-violet-400/25 dark:bg-violet-500/[0.14]',
    }
  }
  if (key.includes('xai') || key.includes('grok')) {
    return {
      surface:
        'bg-gradient-to-br from-zinc-500/[0.05] via-card via-45% to-card dark:from-zinc-400/[0.09]',
      accent: 'from-zinc-500/60 via-zinc-400/30 to-transparent',
      iconBox: 'border-border/75 bg-muted/40',
    }
  }
  return {
    surface: 'bg-card',
    accent: 'from-foreground/20 via-foreground/10 to-transparent',
    iconBox: 'border-border/70 bg-background',
  }
}

const TOKEN_PRICE_DOT_CLASS: Record<PriceType, string> = {
  input: 'bg-sky-500/80',
  output: 'bg-violet-500/80',
  cache: 'bg-emerald-500/80',
  create_cache: 'bg-amber-500/80',
  image: 'bg-pink-500/80',
  audio_input: 'bg-teal-500/80',
  audio_output: 'bg-cyan-500/80',
}

export const ModelCard = memo(function ModelCard(props: ModelCardProps) {
  const { t, i18n } = useTranslation()
  const tokenUnit = props.tokenUnit ?? DEFAULT_TOKEN_UNIT
  const priceRate = props.priceRate ?? 1
  const usdExchangeRate = props.usdExchangeRate ?? 1
  const showRechargePrice = props.showRechargePrice ?? false
  // Prices summarise the model-level price when ordinary requests pay it.
  const model = useMemo(() => withBasePricing(props.model), [props.model])
  const isTokenBased = isTokenBasedModel(model)
  const tokenUnitLabel = tokenUnit === 'K' ? '1K' : '1M'
  const tags = parseTags(props.model.tags)
  const groups = props.model.enable_groups || []
  const endpoints = props.model.supported_endpoint_types || []
  const resolvedProvider = resolveModelProvider(props.model.model_name || '')
  const modelIconKey =
    props.model.icon || props.model.vendor_icon || resolvedProvider?.icon
  const modelIcon = modelIconKey ? getLobeIcon(modelIconKey, 24) : null
  const initial = props.model.model_name?.charAt(0).toUpperCase() || '?'
  const contextBadge = formatCompactContext(props.model.context_length)
  const vendorTheme = getVendorCardTheme(
    props.model.vendor_name || resolvedProvider?.name
  )
  const displaySelection = useMemo(
    () => getDisplayGroupSelection(model, props.selectedGroup),
    [model, props.selectedGroup]
  )
  const activeGroupName =
    props.selectedGroup && props.selectedGroup !== 'all'
      ? props.selectedGroup
      : displaySelection.group
  const activeGroupRatio = formatCompactMultiplier(displaySelection.ratio)
  const baseRatioForActive = activeGroupName
    ? model.base_group_ratio?.[activeGroupName]
    : undefined
  const isDiscountedFromBase =
    baseRatioForActive != null &&
    Number.isFinite(baseRatioForActive) &&
    displaySelection.ratio < baseRatioForActive
  const savingsPercent = getDiscountSavingsPercent(
    displaySelection.ratio,
    baseRatioForActive
  )
  const showActiveRatioPill = Boolean(
    activeGroupRatio &&
    ((props.selectedGroup && props.selectedGroup !== 'all') ||
      displaySelection.ratio !== 1)
  )
  const activeRatioBreakdown = activeGroupName
    ? formatRatioBreakdown({
        group: activeGroupName,
        baseRatio: baseRatioForActive,
        mode: model.group_ratio_mode?.[activeGroupName],
        userGroup: model.user_group,
        userGroupDiscount: model.user_group_discount,
        specialOverrideLabel: t('Special override'),
      })
    : null
  let activeRatioTooltip: string | undefined
  if (activeGroupRatio && activeGroupName) {
    activeRatioTooltip = activeRatioBreakdown
      ? `${activeGroupRatio} (${activeRatioBreakdown})`
      : `${activeGroupName} · ${activeGroupRatio}`
  }
  const isUnconfiguredTaskUsage = isUnconfiguredTaskUsageModel(model)
  const billingTime = useBillingTime(model.billing_expr)
  const currency = useSystemConfigStore((state) => state.config.currency)
  const dynamicPriceOptions = useMemo(
    () => ({
      now: billingTime === undefined ? undefined : new Date(billingTime),
      tokenUnit,
      showRechargePrice,
      priceRate,
      usdExchangeRate,
      groupRatioMultiplier: getDynamicDisplayGroupRatio(
        model,
        props.selectedGroup
      ),
    }),
    [
      model,
      props.selectedGroup,
      billingTime,
      tokenUnit,
      showRechargePrice,
      priceRate,
      usdExchangeRate,
    ]
  )
  const dynamicSummary = useMemo(
    () => getDynamicPricingSummary(model, dynamicPriceOptions),
    // Currency is read indirectly by the price formatter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model, dynamicPriceOptions, currency]
  )
  const baseDynamicEntryMap = useMemo(() => {
    if (!isDiscountedFromBase || baseRatioForActive == null) return null
    const baseSummary = getDynamicPricingSummary(model, {
      ...dynamicPriceOptions,
      groupRatioMultiplier: baseRatioForActive,
    })
    if (!baseSummary) return null
    return new Map(
      baseSummary.entries.map((entry) => [
        entry.key,
        entry.formattedRange ?? entry.formatted,
      ])
    )
    // Currency is read indirectly by the price formatter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    model,
    dynamicPriceOptions,
    isDiscountedFromBase,
    baseRatioForActive,
    currency,
  ])
  const baseGroupRatioMap = useMemo(
    () =>
      isDiscountedFromBase && activeGroupName && baseRatioForActive != null
        ? { [activeGroupName]: baseRatioForActive }
        : null,
    [isDiscountedFromBase, activeGroupName, baseRatioForActive]
  )
  const cardExamplePrice = useMemo(
    () => getCardExamplePrice(model, dynamicPriceOptions),
    // Currency is read indirectly by the price formatter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model, dynamicPriceOptions, currency]
  )

  const handleCardClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null
    if (target?.closest('button, a, [role="button"], input')) {
      return
    }
    props.onClick(props.model.model_name || '')
  }

  let priceSummary: ReactNode
  let useDividedGrid = false
  let dividedGridCols = 'grid-cols-2'

  if (dynamicSummary) {
    const cacheReadEntries = dynamicSummary.secondaryEntries.filter(
      (entry) => entry.field === 'cacheReadPrice' && entry.unit === 'token'
    )
    if (dynamicSummary.isSpecialExpression) {
      priceSummary = (
        <div className='col-span-full min-w-0 px-3 py-2.5'>
          <span className='text-warning text-xs font-medium'>
            {t('Special billing expression')}
          </span>
          <code className='text-muted-foreground mt-1 line-clamp-2 block font-mono text-xs break-all'>
            {dynamicSummary.rawExpression}
          </code>
        </div>
      )
    } else if (
      dynamicSummary.primaryEntries.length > 0 ||
      cacheReadEntries.length > 0
    ) {
      const displayEntries = [
        dynamicSummary.primaryEntries.slice(
          0,
          dynamicSummary.providerCount ? 2 : undefined
        ),
        cacheReadEntries,
      ].flat()
      const hasFooterNotes = Boolean(
        dynamicSummary.isTimePricing ||
        dynamicSummary.isMixedBilling ||
        cardExamplePrice ||
        (dynamicSummary.isTaskUsage &&
          dynamicSummary.tierCount > 1 &&
          dynamicSummary.tier?.label &&
          !dynamicSummary.primaryEntries.some((entry) => entry.formattedRange))
      )
      useDividedGrid =
        !dynamicSummary.isTaskUsage &&
        displayEntries.length >= 2 &&
        displayEntries.length <= 3
      dividedGridCols =
        displayEntries.length === 3 ? 'grid-cols-3' : 'grid-cols-2'

      priceSummary = (
        <>
          <div
            className={cn(
              useDividedGrid
                ? cn('divide-border/50 grid divide-x', dividedGridCols)
                : 'grid grid-cols-[repeat(auto-fit,minmax(88px,1fr))] gap-x-3 gap-y-2 px-3 py-2.5'
            )}
          >
            {displayEntries.map((entry) => {
              const unitLabelKey = getDynamicPriceUnitLabelKey(entry)
              const unitLabel = taskUsageUnitLabel(
                entry,
                i18n.language,
                unitLabelKey ? t(unitLabelKey) : tokenUnitLabel
              )
              let label: ReactNode = null
              if (entry.labelKind !== 'schema') {
                label = t(entry.shortLabel)
              } else {
                label = taskPriceLabel(
                  entry.description,
                  entry.shortLabel,
                  i18n.language
                )
              }
              return (
                <div
                  key={entry.key}
                  className={cn(
                    'flex min-w-0 flex-col gap-0.5',
                    useDividedGrid && 'px-3 py-2.5',
                    dynamicSummary.isTaskUsage && 'col-span-full'
                  )}
                >
                  {label && (
                    <span className='text-muted-foreground text-[11px] font-medium break-words whitespace-normal'>
                      {label}
                    </span>
                  )}
                  <span className='text-foreground flex flex-wrap items-baseline gap-x-1 font-mono text-[15px] font-bold tracking-tight tabular-nums'>
                    <span>{entry.formattedRange ?? entry.formatted}</span>
                    {baseDynamicEntryMap?.get(entry.key) && (
                      <span className='text-muted-foreground/65 text-[11px] font-normal line-through'>
                        {baseDynamicEntryMap.get(entry.key)}
                      </span>
                    )}
                    <span className='text-muted-foreground text-[11px] font-normal whitespace-nowrap'>
                      {' '}
                      / {unitLabel}
                    </span>
                  </span>
                </div>
              )
            })}
          </div>
          {hasFooterNotes && (
            <div className='border-border/50 text-muted-foreground flex flex-col gap-0.5 border-t px-3 py-1.5 text-[11px]'>
              {dynamicSummary.isTimePricing && (
                <span>{t('Current period price')}</span>
              )}
              {dynamicSummary.isMixedBilling && (
                <span>{t('Token or per-call pricing')}</span>
              )}
              {cardExamplePrice && (
                <span className='break-words'>
                  {cardExamplePrice.label} ≈ {cardExamplePrice.formatted}
                </span>
              )}
              {dynamicSummary.isTaskUsage &&
                dynamicSummary.tierCount > 1 &&
                dynamicSummary.tier?.label &&
                !dynamicSummary.primaryEntries.some(
                  (entry) => entry.formattedRange
                ) && (
                  <span className='break-words'>
                    ({dynamicSummary.tier.label})
                  </span>
                )}
            </div>
          )}
        </>
      )
    } else {
      priceSummary = (
        <div className='text-muted-foreground px-3 py-2.5 text-xs'>
          {dynamicSummary.hasUnconfiguredProviders
            ? t('Usage-based billing · price not configured')
            : t('Dynamic Pricing')}
        </div>
      )
    }
  } else if (isUnconfiguredTaskUsage) {
    priceSummary = (
      <div className='text-muted-foreground px-3 py-2.5 text-xs'>
        {t('Usage-based billing · price not configured')}
      </div>
    )
  } else if (isTokenBased) {
    const prices: { type: PriceType; label: string }[] = [
      { type: 'input', label: t('Input') },
      { type: 'output', label: t('Output') },
      ...(model.cache_ratio != null
        ? [{ type: 'cache' as const, label: t('Cached') }]
        : []),
    ]
    priceSummary = (
      <div
        className={cn(
          'divide-border/50 grid divide-x',
          prices.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
        )}
      >
        {prices.map((price) => (
          <div
            key={price.type}
            className='flex min-w-0 flex-col gap-0.5 px-3 py-2.5'
          >
            <span className='text-muted-foreground inline-flex items-center gap-1.5 text-[11px] font-medium'>
              <span
                aria-hidden='true'
                className={cn(
                  'size-1.5 shrink-0 rounded-full',
                  TOKEN_PRICE_DOT_CLASS[price.type]
                )}
              />
              {price.label}
            </span>
            <span className='text-foreground flex flex-wrap items-baseline gap-x-1 font-mono text-[15px] font-bold tracking-tight tabular-nums'>
              <span>
                {formatPrice(
                  model,
                  price.type,
                  tokenUnit,
                  showRechargePrice,
                  priceRate,
                  usdExchangeRate,
                  props.selectedGroup
                )}
              </span>
              {baseGroupRatioMap && activeGroupName && (
                <span className='text-muted-foreground/65 text-[11px] font-normal line-through'>
                  {formatGroupPrice(
                    model,
                    activeGroupName,
                    price.type,
                    tokenUnit,
                    showRechargePrice,
                    priceRate,
                    usdExchangeRate,
                    baseGroupRatioMap
                  )}
                </span>
              )}
              <span className='text-muted-foreground text-[11px] font-normal'>
                {' '}
                / {tokenUnitLabel}
              </span>
            </span>
          </div>
        ))}
      </div>
    )
  } else {
    priceSummary = (
      <div className='flex min-w-0 flex-col gap-0.5 px-3 py-2.5'>
        <span className='text-foreground flex flex-wrap items-baseline gap-x-1 font-mono text-[15px] font-bold tracking-tight tabular-nums'>
          {formatRequestPrice(
            model,
            showRechargePrice,
            priceRate,
            usdExchangeRate,
            props.selectedGroup
          )}
          {baseGroupRatioMap && activeGroupName && (
            <span className='text-muted-foreground/65 text-[11px] font-normal line-through'>
              {formatFixedPrice(
                model,
                activeGroupName,
                showRechargePrice,
                priceRate,
                usdExchangeRate,
                baseGroupRatioMap
              )}
            </span>
          )}
          <span className='text-muted-foreground text-[11px] font-normal'>
            {' '}
            / {t('request')}
          </span>
        </span>
      </div>
    )
  }

  return (
    <Card
      onClick={handleCardClick}
      className={cn(
        'group border-border/75 hover:border-foreground/25 relative h-full min-w-0 cursor-pointer gap-0 overflow-hidden rounded-2xl border py-0 ring-0 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_30px_-16px_rgba(0,0,0,0.16)] dark:hover:shadow-[0_14px_30px_-16px_rgba(0,0,0,0.6)]',
        vendorTheme.surface
      )}
    >
      <div
        aria-hidden='true'
        className={cn(
          'pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r opacity-80 transition-opacity group-hover:opacity-100',
          vendorTheme.accent
        )}
      />

      <CardHeader className='flex flex-row items-start gap-3 px-4 pt-4 pb-2.5'>
        <div
          aria-hidden
          className={cn(
            'flex size-11 shrink-0 items-center justify-center rounded-xl border shadow-2xs transition-transform duration-200 group-hover:scale-[1.03]',
            vendorTheme.iconBox
          )}
        >
          {modelIcon || (
            <span className='text-muted-foreground text-sm font-bold'>
              {initial}
            </span>
          )}
        </div>
        <div className='min-w-0 flex-1'>
          <h3
            className='text-foreground line-clamp-2 font-mono text-[15.5px] leading-snug font-semibold tracking-[-0.015em] [overflow-wrap:anywhere]'
            title={props.model.model_name}
          >
            {props.model.model_name}
          </h3>
          {(props.model.vendor_name || contextBadge) && (
            <div className='mt-1 flex flex-wrap items-center gap-1.5 text-xs'>
              {props.model.vendor_name && (
                <p
                  className='text-muted-foreground truncate font-medium'
                  title={props.model.vendor_name}
                >
                  {props.model.vendor_name}
                </p>
              )}
              {contextBadge && (
                <span className='border-border/70 bg-background/80 text-muted-foreground rounded-md border px-1.5 py-0.5 font-mono text-[10px] leading-none font-medium tabular-nums'>
                  {contextBadge}
                </span>
              )}
            </div>
          )}
        </div>
        <CopyButton
          value={props.model.model_name}
          tooltip={t('Copy model name')}
          className='text-muted-foreground hover:bg-background/80 hover:text-foreground size-7 shrink-0 rounded-lg'
          iconClassName='size-3.5'
        />
      </CardHeader>

      <CardContent className='flex flex-1 flex-col gap-3 px-4 pt-0 pb-3.5'>
        <div className='flex min-w-0 flex-col gap-1.5'>
          <p
            className={cn(
              'line-clamp-2 leading-5 break-words',
              props.model.description
                ? 'text-muted-foreground text-[13px]'
                : 'text-muted-foreground/50 text-xs'
            )}
          >
            {props.model.description || t('No description available.')}
          </p>
          {tags.length > 0 && (
            <div
              role='group'
              aria-label={t('Tags')}
              className='text-muted-foreground flex min-w-0 items-baseline gap-1.5 text-xs'
            >
              <span className='text-muted-foreground/80 shrink-0 text-[11px]'>
                {t('Tags')}
              </span>
              <span
                className='border-border/60 bg-background/70 text-foreground/80 truncate rounded-md border px-1.5 py-0.5 text-[11px]'
                title={tags.join(', ')}
              >
                {tags.slice(0, 2).join(', ')}
              </span>
              {tags.length > 2 && (
                <span
                  className='text-muted-foreground shrink-0 text-[11px]'
                  title={tags.slice(2).join(', ')}
                >
                  +{tags.length - 2}
                </span>
              )}
            </div>
          )}
        </div>

        <div
          role='group'
          aria-label={t('Pricing')}
          className='border-border/65 bg-background/80 dark:bg-muted/25 mt-auto overflow-hidden rounded-xl border'
        >
          <div className='border-border/50 bg-muted/35 flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5'>
            <ModelBillingModeBadge model={props.model} appearance='caption' />
            <div className='flex items-center gap-1.5'>
              {showActiveRatioPill && activeGroupRatio && (
                <span
                  title={activeRatioTooltip}
                  className={cn(
                    'rounded-md border px-1.5 py-0.5 font-mono text-[10.5px] leading-none font-medium tabular-nums',
                    isDiscountedFromBase
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-border/70 bg-background/90 text-foreground/85'
                  )}
                >
                  {activeGroupName
                    ? `${activeGroupName} · ${activeGroupRatio}`
                    : activeGroupRatio}
                </span>
              )}
              {savingsPercent != null && (
                <span
                  title={activeRatioTooltip}
                  className='rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10.5px] leading-none font-semibold text-emerald-700 tabular-nums dark:bg-emerald-500/20 dark:text-emerald-300'
                >
                  {t('Save {{percent}}%', { percent: savingsPercent })}
                </span>
              )}
              {dynamicSummary?.providerCount && (
                <span className='text-muted-foreground text-[11px] break-words'>
                  {t('{{count}} providers', {
                    count: dynamicSummary.providerCount,
                  })}
                  {dynamicSummary.hasUnconfiguredProviders &&
                    ` · ${t('Not configured for some providers')}`}
                </span>
              )}
            </div>
          </div>
          {priceSummary}
        </div>

        {(groups.length > 0 || endpoints.length > 0) && (
          <dl className='flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs'>
            {groups.length > 0 && (
              <div className='flex min-w-0 items-center gap-1.5'>
                <dt className='text-muted-foreground shrink-0 text-[11px]'>
                  {t('Groups')}
                </dt>
                <dd className='flex min-w-0 items-center gap-1'>
                  <span
                    className='border-border/60 bg-muted/45 text-foreground/85 max-w-[140px] truncate rounded-md border px-1.5 py-0.5 text-[11px] font-medium'
                    title={groups.join(', ')}
                  >
                    {groups[0]}
                  </span>
                  {groups.length > 1 && (
                    <span
                      className='text-muted-foreground shrink-0 font-mono text-[11px] tabular-nums'
                      title={groups.slice(1).join(', ')}
                    >
                      +{groups.length - 1}
                    </span>
                  )}
                </dd>
              </div>
            )}
            {endpoints.length > 0 && (
              <div className='flex min-w-0 items-center gap-1.5'>
                <dt className='text-muted-foreground shrink-0 text-[11px]'>
                  {t('Endpoints')}
                </dt>
                <dd className='flex min-w-0 items-center gap-1'>
                  <span
                    className='border-border/60 bg-muted/45 text-foreground/80 max-w-[170px] truncate rounded-md border px-1.5 py-0.5 font-mono text-[11px]'
                    title={endpoints.join(', ')}
                  >
                    {endpoints.slice(0, 2).join(', ')}
                  </span>
                  {endpoints.length > 2 && (
                    <span
                      className='text-muted-foreground shrink-0 font-mono text-[11px] tabular-nums'
                      title={endpoints.slice(2).join(', ')}
                    >
                      +{endpoints.length - 2}
                    </span>
                  )}
                </dd>
              </div>
            )}
          </dl>
        )}
      </CardContent>

      <CardFooter className='border-border/60 bg-muted/20 mt-auto border-t px-4 py-2.5'>
        <ModelPerfBadge perf={props.perf}>
          <Button
            variant='ghost'
            size='sm'
            className='bg-background/85 text-foreground/80 ring-border/65 group-hover:bg-foreground group-hover:text-background h-7 shrink-0 gap-0.5 rounded-lg px-2.5 text-xs font-medium shadow-2xs ring-1 transition-all group-hover:ring-0'
            onClick={() => props.onClick(props.model.model_name || '')}
          >
            {t('Details')}
            <ChevronRight
              aria-hidden
              className='size-3.5 transition-transform group-hover:translate-x-0.5'
            />
          </Button>
        </ModelPerfBadge>
      </CardFooter>
    </Card>
  )
})
