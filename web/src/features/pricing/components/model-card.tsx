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
import type { BillingCurrencyType } from '@/lib/currency'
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
  displayCurrency?: BillingCurrencyType
  selectedGroup?: string
  perf?: ModelPerfBadgeData
}

export const ModelCard = memo(function ModelCard(props: ModelCardProps) {
  const { t, i18n } = useTranslation()
  const tokenUnit = props.tokenUnit ?? DEFAULT_TOKEN_UNIT
  const priceRate = props.priceRate ?? 1
  const usdExchangeRate = props.usdExchangeRate ?? 1
  const showRechargePrice = props.showRechargePrice ?? false
  // Prices summarise the model-level price when ordinary requests pay it.
  const model = useMemo(
    () => withBasePricing(props.model, props.selectedGroup),
    [props.model, props.selectedGroup]
  )
  const isTokenBased = isTokenBasedModel(model)
  const tokenUnitLabel = tokenUnit === 'K' ? '1K' : '1M'
  const tags = parseTags(props.model.tags)
  const resolvedProvider = resolveModelProvider(props.model.model_name || '')
  const modelIconKey =
    props.model.icon || props.model.vendor_icon || resolvedProvider?.icon
  const modelIcon = modelIconKey ? getLobeIcon(modelIconKey, 24) : null
  const initial = props.model.model_name?.charAt(0).toUpperCase() || '?'
  const contextBadge = formatCompactContext(props.model.context_length)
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
    : 1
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
  const ratioLabelPrefix = activeGroupName || model.user_group || null
  const activeRatioPillLabel =
    ratioLabelPrefix && activeGroupRatio
      ? `${ratioLabelPrefix} · ${activeGroupRatio}`
      : activeGroupRatio
  let activeRatioTooltip: string | undefined
  if (activeGroupRatio && activeGroupName) {
    activeRatioTooltip = activeRatioBreakdown
      ? `${activeGroupRatio} (${activeRatioBreakdown})`
      : `${activeGroupName} · ${activeGroupRatio}`
  } else if (activeGroupRatio && model.user_group) {
    activeRatioTooltip = `${model.user_group} · ${activeGroupRatio}`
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
      displayCurrency: props.displayCurrency,
      groupRatioMultiplier: getDynamicDisplayGroupRatio(
        model,
        props.selectedGroup
      ),
    }),
    [
      model,
      props.selectedGroup,
      props.displayCurrency,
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
  const basePriceGroupKey = activeGroupName ?? '_base'
  const baseGroupRatioMap = useMemo(
    () =>
      isDiscountedFromBase && baseRatioForActive != null
        ? { [basePriceGroupKey]: baseRatioForActive }
        : null,
    [isDiscountedFromBase, basePriceGroupKey, baseRatioForActive]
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
                ? cn('divide-border/45 mt-2.5 grid divide-x', dividedGridCols)
                : 'mt-2.5 grid grid-cols-[repeat(auto-fit,minmax(92px,1fr))] gap-x-4 gap-y-2.5'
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
              const originalPrice = baseDynamicEntryMap?.get(entry.key)
              return (
                <div
                  key={entry.key}
                  className={cn(
                    'flex min-w-0 flex-col gap-1',
                    useDividedGrid && 'first:pl-0 last:pr-0 px-3',
                    dynamicSummary.isTaskUsage && 'col-span-full'
                  )}
                >
                  {label && (
                    <span className='text-muted-foreground/85 text-[11px] leading-none font-medium break-words whitespace-normal'>
                      {label}
                    </span>
                  )}
                  <span className='flex flex-wrap items-baseline gap-x-1 font-mono text-[17px] leading-tight font-semibold tracking-[-0.025em] tabular-nums'>
                    <span
                      className={
                        isDiscountedFromBase
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-foreground'
                      }
                    >
                      {entry.formattedRange ?? entry.formatted}
                    </span>
                    <span className='text-muted-foreground/65 text-[11px] font-normal whitespace-nowrap'>
                      {' '}
                      / {unitLabel}
                    </span>
                  </span>
                  {originalPrice && (
                    <span className='text-muted-foreground/50 font-mono text-[11px] leading-none font-normal tabular-nums line-through'>
                      {originalPrice}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
          {hasFooterNotes && (
            <div className='border-border/45 text-muted-foreground/80 mt-2.5 flex flex-col gap-0.5 border-t pt-2 text-[11px]'>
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
        <div className='text-muted-foreground mt-2.5 text-xs'>
          {dynamicSummary.hasUnconfiguredProviders
            ? t('Usage-based billing · price not configured')
            : t('Dynamic Pricing')}
        </div>
      )
    }
  } else if (isUnconfiguredTaskUsage) {
    priceSummary = (
      <div className='text-muted-foreground mt-2.5 text-xs'>
        {model.price_unavailable
          ? t('No available price')
          : t('Usage-based billing · price not configured')}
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
          'divide-border/45 mt-2.5 grid divide-x',
          prices.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
        )}
      >
        {prices.map((price) => {
          const originalPrice = baseGroupRatioMap
            ? formatGroupPrice(
                model,
                basePriceGroupKey,
                price.type,
                tokenUnit,
                showRechargePrice,
                priceRate,
                usdExchangeRate,
                baseGroupRatioMap,
                props.displayCurrency
              )
            : null
          return (
            <div
              key={price.type}
              className='flex min-w-0 flex-col gap-1 px-3 first:pl-0 last:pr-0'
            >
              <span className='text-muted-foreground/85 text-[11px] leading-none font-medium'>
                {price.label}
              </span>
              <span className='flex flex-wrap items-baseline gap-x-1 font-mono text-[17px] leading-tight font-semibold tracking-[-0.025em] tabular-nums'>
                <span
                  className={
                    isDiscountedFromBase
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-foreground'
                  }
                >
                  {formatPrice(
                    model,
                    price.type,
                    tokenUnit,
                    showRechargePrice,
                    priceRate,
                    usdExchangeRate,
                    props.selectedGroup,
                    true,
                    props.displayCurrency
                  )}
                </span>
                <span className='text-muted-foreground/65 text-[11px] font-normal'>
                  {' '}
                  / {tokenUnitLabel}
                </span>
              </span>
              {originalPrice && (
                <span className='text-muted-foreground/50 font-mono text-[11px] leading-none font-normal tabular-nums line-through'>
                  {originalPrice}
                </span>
              )}
            </div>
          )
        })}
      </div>
    )
  } else {
    const originalFixedPrice = baseGroupRatioMap
      ? formatFixedPrice(
          model,
          basePriceGroupKey,
          showRechargePrice,
          priceRate,
          usdExchangeRate,
          baseGroupRatioMap,
          props.displayCurrency
        )
      : null
    priceSummary = (
      <div className='mt-2.5 flex min-w-0 flex-col gap-1'>
        <span
          className={cn(
            'flex flex-wrap items-baseline gap-x-1 font-mono text-[17px] leading-tight font-semibold tracking-[-0.025em] tabular-nums',
            isDiscountedFromBase
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-foreground'
          )}
        >
          {formatRequestPrice(
            model,
            showRechargePrice,
            priceRate,
            usdExchangeRate,
            props.selectedGroup,
            true,
            props.displayCurrency
          )}
          <span className='text-muted-foreground/65 text-[11px] font-normal'>
            {' '}
            / {t('request')}
          </span>
        </span>
        {originalFixedPrice && (
          <span className='text-muted-foreground/50 font-mono text-[11px] leading-none font-normal tabular-nums line-through'>
            {originalFixedPrice}
          </span>
        )}
      </div>
    )
  }

  return (
    <Card
      data-card-hover='false'
      onClick={handleCardClick}
      className='group border-border/80 bg-card hover:border-foreground/20 dark:hover:border-foreground/25 relative h-full min-w-0 cursor-pointer gap-0 overflow-hidden rounded-2xl border py-0 shadow-[0_1px_2px_rgba(20,20,19,0.035),0_4px_12px_-6px_rgba(20,20,19,0.04)] ring-0 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_32px_-14px_rgba(20,20,19,0.14),0_2px_6px_-2px_rgba(20,20,19,0.05)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] dark:hover:shadow-[0_16px_36px_-14px_rgba(0,0,0,0.7)]'
    >
      <div
        aria-hidden='true'
        className='from-chart-1/[0.06] pointer-events-none absolute inset-0 bg-gradient-to-br via-transparent via-45% to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100'
      />

      <CardHeader className='relative flex flex-row items-start gap-3.5 px-5 pt-4.5 pb-2.5'>
        <div
          aria-hidden
          className='border-border/75 from-background to-muted/45 group-hover:border-border dark:from-muted/45 dark:to-muted/20 flex size-11 shrink-0 items-center justify-center rounded-xl border bg-gradient-to-b shadow-[0_1px_2px_rgba(20,20,19,0.05),inset_0_1px_0_rgba(255,255,255,0.8)] transition-transform duration-200 group-hover:scale-[1.03] dark:shadow-none'
        >
          {modelIcon || (
            <span className='text-muted-foreground font-mono text-sm font-semibold'>
              {initial}
            </span>
          )}
        </div>
        <div className='min-w-0 flex-1 pt-0.5'>
          <h3
            className='text-foreground line-clamp-2 font-sans text-[15.5px] leading-snug font-semibold tracking-[-0.02em] [overflow-wrap:anywhere]'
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
              {props.model.vendor_name && contextBadge && (
                <span
                  aria-hidden='true'
                  className='text-muted-foreground/35 text-[10px]'
                >
                  ·
                </span>
              )}
              {contextBadge && (
                <span className='bg-muted/70 text-muted-foreground rounded-md px-1.5 py-0.5 font-mono text-[10.5px] leading-none font-medium tabular-nums'>
                  {contextBadge}
                </span>
              )}
            </div>
          )}
        </div>
        <div className='flex shrink-0 items-center gap-1'>
          {savingsPercent != null && (
            <span
              title={activeRatioTooltip}
              className='rounded-full bg-emerald-500/12 px-2 py-0.5 text-[11px] leading-4 font-semibold text-emerald-700 tabular-nums ring-1 ring-emerald-500/20 ring-inset dark:bg-emerald-500/18 dark:text-emerald-300 dark:ring-emerald-400/25'
            >
              {t('Save {{percent}}%', { percent: savingsPercent })}
            </span>
          )}
          <CopyButton
            value={props.model.model_name}
            tooltip={t('Copy model name')}
            className='text-muted-foreground/55 hover:bg-muted/80 hover:text-foreground size-7 shrink-0 rounded-lg transition-colors'
            iconClassName='size-3.5'
          />
        </div>
      </CardHeader>

      <CardContent className='relative flex flex-1 flex-col gap-3 px-5 pt-0 pb-4'>
        <div className='flex min-w-0 flex-col gap-1.5'>
          <p
            className={cn(
              'break-words',
              props.model.description
                ? 'text-muted-foreground line-clamp-2 text-[12.5px] leading-[1.55]'
                : 'text-muted-foreground/40 truncate text-[11.5px] leading-4'
            )}
          >
            {props.model.description || t('No description available.')}
          </p>
          {tags.length > 0 && (
            <div
              role='group'
              aria-label={t('Tags')}
              className='text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs'
            >
              <span className='text-muted-foreground/70 shrink-0 text-[11px]'>
                {t('Tags')}
              </span>
              <span
                className='bg-muted/60 text-foreground/75 truncate rounded-md px-1.5 py-0.5 text-[11px]'
                title={tags.join(', ')}
              >
                {tags.slice(0, 2).join(', ')}
              </span>
              {tags.length > 2 && (
                <span
                  className='text-muted-foreground/70 shrink-0 font-mono text-[11px] tabular-nums'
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
          className='bg-muted/40 ring-border/45 dark:bg-muted/25 mt-auto rounded-xl px-3.5 py-3 ring-1 ring-inset'
        >
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <ModelBillingModeBadge
              model={model}
              appearance='caption'
              className='text-[11px] font-medium opacity-85'
            />
            <div className='flex items-center gap-1.5'>
              {showActiveRatioPill && activeRatioPillLabel && (
                <span
                  title={activeRatioTooltip}
                  className={cn(
                    'rounded-md px-1.5 py-0.5 font-mono text-[10.5px] leading-none font-medium tabular-nums',
                    isDiscountedFromBase
                      ? 'bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                      : 'bg-background/85 text-muted-foreground ring-border/55 ring-1 ring-inset'
                  )}
                >
                  {activeRatioPillLabel}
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
      </CardContent>

      <CardFooter className='border-border/50 bg-muted/20 relative mt-auto border-t px-5 py-3'>
        <ModelPerfBadge perf={props.perf}>
          <Button
            variant='ghost'
            size='sm'
            className='text-muted-foreground group-hover:bg-foreground group-hover:text-background h-7 shrink-0 gap-0.5 rounded-lg px-2.5 text-xs font-medium transition-all duration-150'
            onClick={() => props.onClick(props.model.model_name || '')}
          >
            {t('Details')}
            <ChevronRight
              aria-hidden
              className='size-3.5 transition-transform duration-150 group-hover:translate-x-0.5'
            />
          </Button>
        </ModelPerfBadge>
      </CardFooter>
    </Card>
  )
})
