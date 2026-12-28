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
import type { CellContext, HeaderContext } from '@tanstack/react-table'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { BadgeListCell } from '@/components/data-table'
import { StatusBadge } from '@/components/status-badge'
import {
  formatLatency,
  formatUptimePct,
  getSuccessRateTextClass,
} from '@/features/performance-metrics/lib/format'
import { getLobeIcon } from '@/lib/lobe-icon'
import { resolveModelProvider } from '@/lib/model-provider'
import { cn } from '@/lib/utils'
import { useSystemConfigStore } from '@/stores/system-config-store'

import { DEFAULT_TOKEN_UNIT, FILTER_ALL, SORT_OPTIONS } from '../constants'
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
import { taskUsageUnitLabel } from '../lib/task-price-display'
import type { PricingModel, TokenUnit } from '../types'
import { CachedPriceCell } from './cached-price-cell'
import { ModelBillingModeBadge } from './model-billing-mode-badge'
import { usePricingCatalogContext } from './pricing-catalog-context'

function useRowDiscountContext(
  listedModel: PricingModel,
  selectedGroup?: string
) {
  const model = useMemo(() => withBasePricing(listedModel), [listedModel])
  const displaySelection = useMemo(
    () => getDisplayGroupSelection(model, selectedGroup),
    [model, selectedGroup]
  )
  const activeGroupName =
    selectedGroup && selectedGroup !== FILTER_ALL
      ? selectedGroup
      : displaySelection.group
  const baseRatioForActive = activeGroupName
    ? model.base_group_ratio?.[activeGroupName]
    : undefined
  const isDiscounted =
    baseRatioForActive != null &&
    Number.isFinite(baseRatioForActive) &&
    displaySelection.ratio < baseRatioForActive
  const savingsPercent = getDiscountSavingsPercent(
    displaySelection.ratio,
    baseRatioForActive
  )

  return {
    model,
    displaySelection,
    activeGroupName,
    baseRatioForActive,
    isDiscounted,
    savingsPercent,
  }
}

function SortableColumnHeader(props: {
  label: string
  unit?: string
  align?: 'left' | 'right'
  sortBy?: string
  ascSort?: string
  descSort?: string
  onSortChange?: (value: string) => void
}) {
  const isAsc = Boolean(props.ascSort && props.sortBy === props.ascSort)
  const isDesc = Boolean(props.descSort && props.sortBy === props.descSort)
  const isSortable = Boolean(props.onSortChange && props.ascSort)

  const handleToggle = () => {
    if (!props.onSortChange || !props.ascSort) return
    if (isAsc && props.descSort) {
      props.onSortChange(props.descSort)
      return
    }
    props.onSortChange(props.ascSort)
  }

  let SortIcon = ArrowUpDown
  if (isAsc) SortIcon = ArrowUp
  if (isDesc) SortIcon = ArrowDown

  const content = (
    <>
      <span>{props.label}</span>
      {props.unit && (
        <span className='text-muted-foreground/65 font-mono text-[10.5px] font-normal'>
          /{props.unit}
        </span>
      )}
      {isSortable && (
        <SortIcon
          aria-hidden='true'
          className={cn(
            'size-3 shrink-0 transition-opacity',
            isAsc || isDesc
              ? 'text-foreground opacity-100'
              : 'opacity-45 group-hover/sort:opacity-90'
          )}
        />
      )}
    </>
  )

  if (!isSortable) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1',
          props.align === 'right' && 'w-full justify-end'
        )}
      >
        {content}
      </span>
    )
  }

  return (
    <button
      type='button'
      onClick={handleToggle}
      className={cn(
        'group/sort hover:text-foreground inline-flex items-center gap-1 transition-colors',
        props.align === 'right' && 'w-full justify-end',
        (isAsc || isDesc) && 'text-foreground'
      )}
    >
      {content}
    </button>
  )
}

export function ModelColumnHeader(_ctx: HeaderContext<PricingModel, unknown>) {
  const { t } = useTranslation()
  const { sortBy, onSortChange } = usePricingCatalogContext()
  return (
    <SortableColumnHeader
      label={t('Model')}
      sortBy={sortBy}
      ascSort={SORT_OPTIONS.NAME}
      onSortChange={onSortChange}
    />
  )
}

export function InputColumnHeader(_ctx: HeaderContext<PricingModel, unknown>) {
  const { t } = useTranslation()
  const { tokenUnit, sortBy, onSortChange } = usePricingCatalogContext()
  return (
    <SortableColumnHeader
      label={t('Input')}
      unit={tokenUnit === 'K' ? '1K' : '1M'}
      align='right'
      sortBy={sortBy}
      ascSort={SORT_OPTIONS.INPUT_PRICE_LOW}
      descSort={SORT_OPTIONS.INPUT_PRICE_HIGH}
      onSortChange={onSortChange}
    />
  )
}

export function OutputColumnHeader(_ctx: HeaderContext<PricingModel, unknown>) {
  const { t } = useTranslation()
  const { tokenUnit, sortBy, onSortChange } = usePricingCatalogContext()
  return (
    <SortableColumnHeader
      label={t('Output')}
      unit={tokenUnit === 'K' ? '1K' : '1M'}
      align='right'
      sortBy={sortBy}
      ascSort={SORT_OPTIONS.OUTPUT_PRICE_LOW}
      descSort={SORT_OPTIONS.OUTPUT_PRICE_HIGH}
      onSortChange={onSortChange}
    />
  )
}

export function CachedColumnHeader(_ctx: HeaderContext<PricingModel, unknown>) {
  const { t } = useTranslation()
  const { tokenUnit } = usePricingCatalogContext()
  return (
    <SortableColumnHeader
      label={t('Cached')}
      unit={tokenUnit === 'K' ? '1K' : '1M'}
      align='right'
    />
  )
}

export function GroupDiscountColumnHeader(
  _ctx: HeaderContext<PricingModel, unknown>
) {
  const { t } = useTranslation()
  return <span>{t('Group & Discount')}</span>
}

export function EndpointsColumnHeader(
  _ctx: HeaderContext<PricingModel, unknown>
) {
  const { t } = useTranslation()
  return <span>{t('Endpoints')}</span>
}

export function DetailsColumnHeader(
  _ctx: HeaderContext<PricingModel, unknown>
) {
  const { t } = useTranslation()
  return <span className='block text-right'>{t('Details')}</span>
}

export function ModelIdentityCell(ctx: CellContext<PricingModel, unknown>) {
  const { t } = useTranslation()
  const model = ctx.row.original
  const resolved = resolveModelProvider(model.model_name || '')
  const modelIconKey = model.icon || model.vendor_icon || resolved?.icon
  const modelIcon = modelIconKey ? getLobeIcon(modelIconKey, 18) : null
  const contextBadge = formatCompactContext(model.context_length)
  const tags = parseTags(model.tags)
  const subtitle =
    model.description || (tags.length > 0 ? tags.slice(0, 3).join(' · ') : '')

  return (
    <div className='group/model flex max-w-full min-w-0 items-center gap-2.5'>
      <span className='border-border/70 bg-muted/30 flex size-8 shrink-0 items-center justify-center rounded-lg border shadow-2xs'>
        {modelIcon ?? (
          <span className='text-muted-foreground text-xs font-semibold'>
            {model.model_name?.charAt(0).toUpperCase() || '?'}
          </span>
        )}
      </span>
      <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
        <div className='flex min-w-0 items-center gap-1.5'>
          <span
            title={model.model_name}
            className='text-foreground truncate font-mono text-[13.5px] font-semibold tracking-[-0.01em]'
          >
            {model.model_name}
          </span>
          {contextBadge && (
            <span className='border-border/65 bg-muted/45 text-muted-foreground shrink-0 rounded px-1 py-0.5 font-mono text-[10px] leading-none font-medium tabular-nums'>
              {contextBadge}
            </span>
          )}
          {!isTokenBasedModel(withBasePricing(model)) && (
            <ModelBillingModeBadge
              model={model}
              appearance='caption'
              className='shrink-0'
            />
          )}
          <span onClick={(e) => e.stopPropagation()} className='shrink-0'>
            <CopyButton
              value={model.model_name}
              tooltip={t('Copy model name')}
              className='text-muted-foreground size-5 rounded opacity-0 transition-opacity group-hover/model:opacity-100 focus-visible:opacity-100'
              iconClassName='size-3'
            />
          </span>
        </div>
        <div className='text-muted-foreground flex min-w-0 items-center gap-1.5 text-[11.5px]'>
          {model.vendor_name && (
            <span className='text-foreground/75 shrink-0 font-medium'>
              {model.vendor_name}
            </span>
          )}
          {model.vendor_name && subtitle && (
            <span aria-hidden='true' className='opacity-40'>
              ·
            </span>
          )}
          {subtitle && (
            <span className='truncate' title={subtitle}>
              {subtitle}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

function CatalogPriceColumnCell(props: {
  model: PricingModel
  side: 'input' | 'output'
}) {
  const { t, i18n } = useTranslation()
  const options = usePricingCatalogContext()
  const tokenUnit: TokenUnit = options.tokenUnit ?? DEFAULT_TOKEN_UNIT
  const priceRate = options.priceRate ?? 1
  const usdExchangeRate = options.usdExchangeRate ?? 1
  const showRechargePrice = options.showRechargePrice ?? false
  const selectedGroup = options.selectedGroup

  const { model, activeGroupName, baseRatioForActive, isDiscounted } =
    useRowDiscountContext(props.model, selectedGroup)

  const currency = useSystemConfigStore((s) => s.config.currency)
  const billingTime = useBillingTime(model.billing_expr)

  const dynamicOptions = useMemo(
    () => ({
      now: billingTime === undefined ? undefined : new Date(billingTime),
      tokenUnit,
      showRechargePrice,
      priceRate,
      usdExchangeRate,
      groupRatioMultiplier: getDynamicDisplayGroupRatio(model, selectedGroup),
    }),
    [
      model,
      selectedGroup,
      billingTime,
      tokenUnit,
      showRechargePrice,
      priceRate,
      usdExchangeRate,
    ]
  )

  const dynamicSummary = useMemo(
    () => getDynamicPricingSummary(model, dynamicOptions),
    // Currency is read indirectly by the price formatter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model, dynamicOptions, currency]
  )

  const baseDynamicEntryMap = useMemo(() => {
    if (!isDiscounted || baseRatioForActive == null || !dynamicSummary) {
      return null
    }
    const baseSummary = getDynamicPricingSummary(model, {
      ...dynamicOptions,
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
    dynamicOptions,
    isDiscounted,
    baseRatioForActive,
    dynamicSummary,
    currency,
  ])

  const cardExamplePrice = useMemo(
    () =>
      props.side === 'output'
        ? getCardExamplePrice(model, dynamicOptions)
        : null,
    // Currency is read indirectly by the price formatter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model, props.side, dynamicOptions, currency]
  )

  if (dynamicSummary) {
    if (dynamicSummary.isSpecialExpression) {
      if (props.side === 'output') {
        return (
          <span className='text-muted-foreground/35 block text-right text-xs'>
            —
          </span>
        )
      }
      return (
        <span className='text-warning block text-right text-xs font-medium'>
          {t('Special billing expression')}
        </span>
      )
    }

    const tokenField = props.side === 'input' ? 'inputPrice' : 'outputPrice'
    const tokenEntry = dynamicSummary.entries.find(
      (entry) => entry.field === tokenField && entry.unit === 'token'
    )
    if (tokenEntry) {
      const original = baseDynamicEntryMap?.get(tokenEntry.key)
      return (
        <div className='flex flex-col items-end gap-0.5 text-right'>
          <div className='flex flex-wrap items-baseline justify-end gap-x-1.5 font-mono tabular-nums'>
            <span
              className={cn(
                'text-[13.5px] font-semibold tracking-tight',
                isDiscounted
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-foreground'
              )}
            >
              {tokenEntry.formattedRange ?? tokenEntry.formatted}
            </span>
            {original && (
              <span className='text-muted-foreground/60 text-[11px] font-normal line-through'>
                {original}
              </span>
            )}
          </div>
          {props.side === 'input' && dynamicSummary.isTimePricing && (
            <span className='text-muted-foreground text-[10.5px]'>
              {t('Current period price')}
            </span>
          )}
        </div>
      )
    }

    if (props.side === 'input') {
      const primary = dynamicSummary.primaryEntries[0]
      if (!primary) {
        return (
          <span className='text-muted-foreground block text-right text-xs'>
            {dynamicSummary.hasUnconfiguredProviders
              ? t('Not configured')
              : t('Dynamic Pricing')}
          </span>
        )
      }
      const unitKey = getDynamicPriceUnitLabelKey(primary)
      const unitLabel = taskUsageUnitLabel(
        primary,
        i18n.language,
        unitKey ? t(unitKey) : ''
      )
      const original = baseDynamicEntryMap?.get(primary.key)
      return (
        <div className='flex flex-col items-end gap-0.5 text-right'>
          <div className='flex flex-wrap items-baseline justify-end gap-x-1 font-mono tabular-nums'>
            <span
              className={cn(
                'text-[13.5px] font-semibold tracking-tight',
                isDiscounted
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-foreground'
              )}
            >
              {primary.formattedRange ?? primary.formatted}
            </span>
            {original && (
              <span className='text-muted-foreground/60 text-[11px] font-normal line-through'>
                {original}
              </span>
            )}
            {unitLabel && (
              <span className='text-muted-foreground text-[11px] font-normal'>
                /{unitLabel}
              </span>
            )}
          </div>
          {dynamicSummary.providerCount && (
            <span className='text-muted-foreground text-[10.5px]'>
              {t('{{count}} providers', {
                count: dynamicSummary.providerCount,
              })}
            </span>
          )}
        </div>
      )
    }

    if (cardExamplePrice) {
      return (
        <div className='text-muted-foreground text-right text-xs tabular-nums'>
          <span className='block truncate'>{cardExamplePrice.label}</span>
          <span className='text-foreground/80 font-mono text-[12px]'>
            ≈ {cardExamplePrice.formatted}
          </span>
        </div>
      )
    }
    const second = dynamicSummary.primaryEntries[1]
    if (second) {
      const unitKey = getDynamicPriceUnitLabelKey(second)
      const unitLabel = taskUsageUnitLabel(
        second,
        i18n.language,
        unitKey ? t(unitKey) : ''
      )
      const original = baseDynamicEntryMap?.get(second.key)
      return (
        <div className='flex flex-wrap items-baseline justify-end gap-x-1 text-right font-mono tabular-nums'>
          <span className='text-foreground text-[13px] font-semibold'>
            {second.formattedRange ?? second.formatted}
          </span>
          {original && (
            <span className='text-muted-foreground/60 text-[11px] line-through'>
              {original}
            </span>
          )}
          {unitLabel && (
            <span className='text-muted-foreground text-[11px]'>
              /{unitLabel}
            </span>
          )}
        </div>
      )
    }
    return (
      <span className='text-muted-foreground/35 block text-right text-xs'>
        —
      </span>
    )
  }

  if (isUnconfiguredTaskUsageModel(model)) {
    return props.side === 'input' ? (
      <span className='text-muted-foreground block text-right text-xs'>
        {t('Not configured')}
      </span>
    ) : (
      <span className='text-muted-foreground/35 block text-right text-xs'>
        —
      </span>
    )
  }

  const tokenBased = isTokenBasedModel(model)
  if (!Number.isFinite(tokenBased ? model.model_ratio : model.model_price)) {
    return props.side === 'input' ? (
      <span className='text-muted-foreground block text-right text-xs'>
        {t('Unset price')}
      </span>
    ) : (
      <span className='text-muted-foreground/35 block text-right text-xs'>
        —
      </span>
    )
  }

  if (!tokenBased) {
    if (props.side === 'output') {
      return (
        <span className='text-muted-foreground/35 block text-right text-xs'>
          —
        </span>
      )
    }
    const effective = formatRequestPrice(
      model,
      showRechargePrice,
      priceRate,
      usdExchangeRate,
      selectedGroup
    )
    const original =
      isDiscounted && activeGroupName && baseRatioForActive != null
        ? formatFixedPrice(
            model,
            activeGroupName,
            showRechargePrice,
            priceRate,
            usdExchangeRate,
            { [activeGroupName]: baseRatioForActive }
          )
        : null
    return (
      <div className='flex flex-wrap items-baseline justify-end gap-x-1 text-right font-mono tabular-nums'>
        <span
          className={cn(
            'text-[13.5px] font-semibold tracking-tight',
            isDiscounted
              ? 'text-emerald-700 dark:text-emerald-300'
              : 'text-foreground'
          )}
        >
          {effective}
        </span>
        {original && (
          <span className='text-muted-foreground/60 text-[11px] font-normal line-through'>
            {original}
          </span>
        )}
        <span className='text-muted-foreground text-[11px] font-normal'>
          /{t('request')}
        </span>
      </div>
    )
  }

  const effective = formatPrice(
    model,
    props.side,
    tokenUnit,
    showRechargePrice,
    priceRate,
    usdExchangeRate,
    selectedGroup
  )
  const original =
    isDiscounted && activeGroupName && baseRatioForActive != null
      ? formatGroupPrice(
          model,
          activeGroupName,
          props.side,
          tokenUnit,
          showRechargePrice,
          priceRate,
          usdExchangeRate,
          { [activeGroupName]: baseRatioForActive }
        )
      : null

  return (
    <div className='flex flex-wrap items-baseline justify-end gap-x-1.5 text-right font-mono tabular-nums'>
      <span
        className={cn(
          'text-[13.5px] font-semibold tracking-tight',
          isDiscounted
            ? 'text-emerald-700 dark:text-emerald-300'
            : 'text-foreground'
        )}
      >
        {effective}
      </span>
      {original && (
        <span className='text-muted-foreground/60 text-[11px] font-normal line-through'>
          {original}
        </span>
      )}
    </div>
  )
}

export function InputPriceCell(ctx: CellContext<PricingModel, unknown>) {
  return <CatalogPriceColumnCell model={ctx.row.original} side='input' />
}

export function OutputPriceCell(ctx: CellContext<PricingModel, unknown>) {
  return <CatalogPriceColumnCell model={ctx.row.original} side='output' />
}

export function CatalogCachedPriceCell(
  ctx: CellContext<PricingModel, unknown>
) {
  const options = usePricingCatalogContext()
  return (
    <CachedPriceCell
      model={ctx.row.original}
      options={options}
      align='right'
      hideUnit
    />
  )
}

export function GroupDiscountCell(ctx: CellContext<PricingModel, unknown>) {
  const { t } = useTranslation()
  const { selectedGroup } = usePricingCatalogContext()
  const {
    model,
    displaySelection,
    activeGroupName,
    baseRatioForActive,
    isDiscounted,
    savingsPercent,
  } = useRowDiscountContext(ctx.row.original, selectedGroup)

  const ratioLabel = formatCompactMultiplier(displaySelection.ratio) ?? '1x'
  const groups = ctx.row.original.enable_groups || []
  const breakdown = activeGroupName
    ? formatRatioBreakdown({
        group: activeGroupName,
        baseRatio: baseRatioForActive,
        mode: model.group_ratio_mode?.[activeGroupName],
        userGroup: model.user_group,
        userGroupDiscount: model.user_group_discount,
        specialOverrideLabel: t('Special override'),
      })
    : null
  const tooltip = breakdown ? `${ratioLabel} (${breakdown})` : undefined

  return (
    <div className='flex min-w-0 flex-col gap-1'>
      <div className='flex flex-wrap items-center gap-1'>
        <span
          title={tooltip}
          className={cn(
            'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[11px] leading-none font-medium tabular-nums',
            isDiscounted
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-border/70 bg-muted/40 text-foreground/85'
          )}
        >
          {activeGroupName && (
            <span className='max-w-[92px] truncate font-sans'>
              {activeGroupName}
            </span>
          )}
          {activeGroupName && (
            <span aria-hidden='true' className='opacity-45'>
              ·
            </span>
          )}
          <span>{ratioLabel}</span>
        </span>
        {savingsPercent != null && (
          <span
            title={tooltip}
            className='inline-flex items-center rounded-md bg-emerald-500/12 px-1.5 py-0.5 text-[10.5px] leading-none font-semibold text-emerald-700 tabular-nums dark:bg-emerald-500/18 dark:text-emerald-300'
          >
            {t('Save {{percent}}%', { percent: savingsPercent })}
          </span>
        )}
      </div>
      {groups.length > 1 && (
        <span
          title={groups.join(', ')}
          className='text-muted-foreground truncate text-[11px]'
        >
          {groups.slice(0, 2).join(', ')}
          {groups.length > 2 ? ` +${groups.length - 2}` : ''}
        </span>
      )}
    </div>
  )
}

export function EndpointsBadgeCell(ctx: CellContext<PricingModel, unknown>) {
  const endpoints = ctx.row.original.supported_endpoint_types || []
  return (
    <BadgeListCell
      items={endpoints.map((ep) => (
        <StatusBadge
          key={ep}
          label={ep}
          variant='neutral'
          size='sm'
          copyable={false}
          className='border-border/60 bg-muted/45 !text-foreground/80 rounded-md border px-1.5 font-mono text-[11px]'
        />
      ))}
    />
  )
}

export function CompactPerfActionCell(ctx: CellContext<PricingModel, unknown>) {
  const { perfMap } = usePricingCatalogContext()
  const perf = perfMap?.get(ctx.row.original.model_name || '')
  const hasSuccess = perf != null && Number.isFinite(perf.success_rate)
  const hasLatency =
    perf != null &&
    Number.isFinite(perf.avg_latency_ms) &&
    perf.avg_latency_ms > 0

  return (
    <div className='flex items-center justify-end gap-2'>
      {hasSuccess ? (
        <div className='flex flex-col items-end leading-tight tabular-nums'>
          <span
            className={cn(
              'font-mono text-[11.5px] font-semibold',
              getSuccessRateTextClass(perf.success_rate)
            )}
          >
            {formatUptimePct(perf.success_rate)}
          </span>
          {hasLatency && (
            <span className='text-muted-foreground font-mono text-[10.5px]'>
              {formatLatency(perf.avg_latency_ms)}
            </span>
          )}
        </div>
      ) : null}
      <ChevronRight
        aria-hidden='true'
        className='text-muted-foreground/60 group-hover/row:text-foreground size-4 shrink-0 transition-transform group-hover/row:translate-x-0.5'
      />
    </div>
  )
}
