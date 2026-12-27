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
  ArrowUpDown,
  Check,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { Fragment, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { DataTableViewModeToggle } from '@/components/data-table'
import {
  sideDrawerContentClassName,
  sideDrawerFormClassName,
  sideDrawerHeaderClassName,
} from '@/components/drawer-layout'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

import {
  ENDPOINT_TYPES,
  FILTER_ALL,
  QUOTA_TYPES,
  getEndpointTypeLabels,
  getQuotaTypeLabels,
  getSortLabels,
  MODEL_ORDER_SORTS,
  type EndpointTypeOption,
  type QuotaTypeOption,
  type SortOption,
  type ViewMode,
} from '../constants'
import type { PricingModel, PricingVendor, TokenUnit } from '../types'
import { PricingSidebar } from './pricing-sidebar'

export interface PricingToolbarProps {
  filteredCount: number
  totalCount?: number
  sortBy: string
  onSortChange: (value: string) => void
  tokenUnit: TokenUnit
  onTokenUnitChange: (value: TokenUnit) => void
  showRechargePrice: boolean
  onRechargePriceChange: (value: boolean) => void
  viewMode: ViewMode
  onViewModeChange: (value: ViewMode) => void
  quotaTypeFilter: string
  endpointTypeFilter: string
  vendorFilter: string
  groupFilter: string
  tagFilter: string
  onQuotaTypeChange: (value: string) => void
  onEndpointTypeChange: (value: string) => void
  onVendorChange: (value: string) => void
  onGroupChange: (value: string) => void
  onTagChange: (value: string) => void
  vendors: PricingVendor[]
  groups: string[]
  groupRatios?: Record<string, number>
  groupIcons?: Record<string, string>
  tags: string[]
  models: PricingModel[]
  hasActiveFilters: boolean
  activeFilterCount: number
  onClearFilters: () => void
  vendorTabs?: ReactNode
  groupPills?: ReactNode
}

export function PricingToolbar(props: PricingToolbarProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const sortLabels = getSortLabels(t)
  const quotaTypeLabels = getQuotaTypeLabels(t)
  const endpointTypeLabels = getEndpointTypeLabels(t)
  const sortEntries = Object.entries(sortLabels)
  const sortGroups = [
    {
      id: 'order',
      entries: sortEntries.filter(([value]) => MODEL_ORDER_SORTS.has(value)),
    },
    {
      id: 'other',
      entries: sortEntries.filter(([value]) => !MODEL_ORDER_SORTS.has(value)),
    },
  ]

  const activeChips: { key: string; label: string; onClear: () => void }[] = []
  if (props.quotaTypeFilter !== QUOTA_TYPES.ALL) {
    activeChips.push({
      key: 'quota',
      label:
        quotaTypeLabels[props.quotaTypeFilter as QuotaTypeOption] ??
        props.quotaTypeFilter,
      onClear: () => props.onQuotaTypeChange(QUOTA_TYPES.ALL),
    })
  }
  if (props.endpointTypeFilter !== ENDPOINT_TYPES.ALL) {
    activeChips.push({
      key: 'endpoint',
      label:
        endpointTypeLabels[props.endpointTypeFilter as EndpointTypeOption] ??
        props.endpointTypeFilter,
      onClear: () => props.onEndpointTypeChange(ENDPOINT_TYPES.ALL),
    })
  }
  if (props.tagFilter !== FILTER_ALL) {
    activeChips.push({
      key: 'tag',
      label: props.tagFilter,
      onClear: () => props.onTagChange(FILTER_ALL),
    })
  }

  const filterButton = (
    <Button
      type='button'
      variant={props.activeFilterCount > 0 ? 'secondary' : 'outline'}
      size='sm'
      onClick={() => setFiltersOpen(true)}
      className='h-8 shrink-0 gap-1.5 rounded-lg px-2.5 text-xs font-medium'
    >
      <SlidersHorizontal className='size-3.5' />
      {t('Filter')}
      {props.activeFilterCount > 0 && (
        <Badge className='bg-foreground text-background ml-0.5 h-4 min-w-4 justify-center rounded-full px-1 text-[10px] leading-none'>
          {props.activeFilterCount}
        </Badge>
      )}
    </Button>
  )

  const countDisplay = (
    <div className='text-muted-foreground flex shrink-0 items-baseline gap-1 text-xs'>
      <span className='text-foreground font-semibold tabular-nums'>
        {formatNumber(props.filteredCount, locale)}
      </span>
      <span>{props.filteredCount === 1 ? t('model') : t('models')}</span>
      {props.totalCount != null && props.filteredCount !== props.totalCount && (
        <span className='text-muted-foreground/60 tabular-nums'>
          / {formatNumber(props.totalCount, locale)}
        </span>
      )}
    </div>
  )

  const activeFilterControls = (
    <>
      {activeChips.map((chip) => (
        <button
          key={chip.key}
          type='button'
          onClick={chip.onClear}
          className='border-border/75 bg-background text-foreground hover:bg-muted inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-[11px] font-medium transition-colors'
        >
          <span>{chip.label}</span>
          <X className='text-muted-foreground size-3' aria-hidden='true' />
        </button>
      ))}

      {props.hasActiveFilters && (
        <Button
          type='button'
          variant='ghost'
          size='sm'
          onClick={props.onClearFilters}
          className='text-muted-foreground hover:text-foreground h-7 shrink-0 gap-1 px-2 text-xs'
        >
          <RotateCcw className='size-3' />
          {t('Reset')}
        </Button>
      )}
    </>
  )

  const rightControls = (
    <div className='flex min-w-0 shrink-0 flex-wrap items-center gap-2'>
      <ToggleGroup
        value={[props.showRechargePrice ? 'recharge' : 'standard']}
        onValueChange={(values) => {
          if (values.length > 0) {
            props.onRechargePriceChange(values[0] === 'recharge')
          }
        }}
        variant='outline'
        size='sm'
        aria-label={t('Price display mode')}
      >
        <ToggleGroupItem value='standard' className='h-8 px-2.5 text-xs'>
          {t('Standard')}
        </ToggleGroupItem>
        <ToggleGroupItem value='recharge' className='h-8 px-2.5 text-xs'>
          {t('Recharge')}
        </ToggleGroupItem>
      </ToggleGroup>
      <ToggleGroup
        value={[props.tokenUnit]}
        onValueChange={(values) => {
          if (values[0] === 'M' || values[0] === 'K') {
            props.onTokenUnitChange(values[0])
          }
        }}
        variant='outline'
        size='sm'
        aria-label={t('Token unit')}
      >
        <ToggleGroupItem value='M' className='h-8 px-2.5 font-mono text-xs'>
          /1M
        </ToggleGroupItem>
        <ToggleGroupItem value='K' className='h-8 px-2.5 font-mono text-xs'>
          /1K
        </ToggleGroupItem>
      </ToggleGroup>

      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          render={
            <Button
              type='button'
              variant='outline'
              size='sm'
              className='h-8 gap-1.5 rounded-lg px-2.5 text-xs'
            />
          }
        >
          <ArrowUpDown className='size-3.5' />
          <span>{sortLabels[props.sortBy as SortOption] || t('Sort')}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end' className='w-48'>
          {sortGroups.map((group, index) => (
            <Fragment key={group.id}>
              {index > 0 && <DropdownMenuSeparator />}
              <DropdownMenuGroup>
                {group.entries.map(([value, label]) => (
                  <DropdownMenuItem
                    key={value}
                    onClick={() => props.onSortChange(value)}
                    className='gap-2'
                  >
                    <Check
                      className={cn(
                        'size-4 shrink-0',
                        props.sortBy === value ? 'opacity-100' : 'opacity-0'
                      )}
                    />
                    {label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </Fragment>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <DataTableViewModeToggle
        value={props.viewMode}
        onChange={props.onViewModeChange}
      />
    </div>
  )

  const hasUnifiedDock = Boolean(props.vendorTabs || props.groupPills)

  return (
    <div className='border-border/75 bg-card overflow-hidden rounded-2xl border shadow-[0_1px_2px_rgba(0,0,0,0.03)]'>
      {hasUnifiedDock ? (
        <>
          <div className='flex flex-wrap items-center justify-between gap-2.5 px-3 py-2.5'>
            <div className='min-w-0 flex-1'>
              {props.vendorTabs ?? (
                <div className='flex flex-wrap items-center gap-2'>
                  {filterButton}
                  {countDisplay}
                </div>
              )}
            </div>
            {rightControls}
          </div>

          <div className='border-border/60 bg-muted/20 flex flex-wrap items-center justify-between gap-2.5 border-t px-3 py-2'>
            <div className='flex min-w-0 flex-1 flex-wrap items-center gap-2'>
              {props.vendorTabs ? filterButton : null}
              {props.vendorTabs && props.groupPills ? (
                <div className='bg-border/65 hidden h-4 w-px sm:block' />
              ) : null}
              {props.groupPills}
              {activeFilterControls}
            </div>
            {props.vendorTabs ? countDisplay : null}
          </div>
        </>
      ) : (
        <div className='flex flex-wrap items-center justify-between gap-2.5 px-3 py-2.5'>
          <div className='flex flex-wrap items-center gap-2'>
            {filterButton}
            <div className='bg-border/60 hidden h-4 w-px sm:block' />
            {countDisplay}
            {activeFilterControls}
          </div>
          {rightControls}
        </div>
      )}

      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetContent
          side='left'
          className={sideDrawerContentClassName('sm:max-w-md')}
        >
          <SheetHeader className={sideDrawerHeaderClassName()}>
            <SheetTitle>{t('Filter')}</SheetTitle>
            <SheetDescription>
              {t('Filter models by provider, group, type, endpoint, and tags.')}
            </SheetDescription>
          </SheetHeader>
          <div className={sideDrawerFormClassName('gap-0')}>
            <PricingSidebar
              quotaTypeFilter={props.quotaTypeFilter}
              endpointTypeFilter={props.endpointTypeFilter}
              vendorFilter={props.vendorFilter}
              groupFilter={props.groupFilter}
              tagFilter={props.tagFilter}
              onQuotaTypeChange={props.onQuotaTypeChange}
              onEndpointTypeChange={props.onEndpointTypeChange}
              onVendorChange={props.onVendorChange}
              onGroupChange={props.onGroupChange}
              onTagChange={props.onTagChange}
              vendors={props.vendors}
              groups={props.groups}
              groupRatios={props.groupRatios}
              groupIcons={props.groupIcons}
              tags={props.tags}
              models={props.models}
              hasActiveFilters={props.hasActiveFilters}
              onClearFilters={props.onClearFilters}
              className='border-0 bg-transparent p-0 shadow-none'
            />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}
