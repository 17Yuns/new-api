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
import { LayoutGrid, Layers } from 'lucide-react'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { GroupMultiplierBadge } from '@/components/group-badge'
import {
  AuthenticatedLayout,
  PublicLayout,
  SectionPageLayout,
} from '@/components/layout'
import { PageTransition } from '@/components/page-transition'
import { getUserGroups } from '@/lib/api'
import { getLobeIcon } from '@/lib/lobe-icon'
import { resolveModelProvider } from '@/lib/model-provider'
import { requireServerSuccess } from '@/lib/server-error-message'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

import {
  LoadingSkeleton,
  EmptyState,
  SearchBar,
  PricingTable,
  PricingToolbar,
  ModelCardGrid,
  ModelDetailsDrawer,
} from './components'
import { EXCLUDED_GROUPS, FILTER_ALL, VIEW_MODES } from './constants'
import { useFilters } from './hooks/use-filters'
import { usePricingData } from './hooks/use-pricing-data'

function formatRatioCompact(ratio: number | undefined): string | undefined {
  if (ratio == null || !Number.isFinite(ratio)) return undefined
  const formatted = Number.isInteger(ratio)
    ? ratio.toString()
    : ratio.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
  return `${formatted}x`
}

function resolveGroupIconName(
  group: string,
  groupIcons?: Record<string, string>
): string | undefined {
  const configured = groupIcons?.[group]?.trim()
  if (configured) return configured
  const matched = resolveModelProvider(`${group}/`)
  if (matched?.icon) return matched.icon
  return resolveModelProvider(group)?.icon
}

function PricingShell(props: {
  signedIn: boolean
  title: string
  headerActions?: ReactNode
  children: ReactNode
}) {
  if (props.signedIn) {
    return (
      <AuthenticatedLayout>
        <SectionPageLayout stackActionsOnMobile>
          <SectionPageLayout.Title>{props.title}</SectionPageLayout.Title>
          {props.headerActions && (
            <SectionPageLayout.Actions>
              {props.headerActions}
            </SectionPageLayout.Actions>
          )}
          <SectionPageLayout.Content>
            {props.children}
          </SectionPageLayout.Content>
        </SectionPageLayout>
      </AuthenticatedLayout>
    )
  }

  return (
    <PublicLayout showMainContainer={false}>
      <PageTransition className='mx-auto w-full max-w-[1440px] px-4 pt-20 pb-10 sm:px-6 lg:px-8'>
        {props.children}
      </PageTransition>
    </PublicLayout>
  )
}

export function Pricing() {
  const { t } = useTranslation()
  const userId = useAuthStore((s) => s.auth.user?.id)
  const signedIn = userId != null
  const [selectedModelName, setSelectedModelName] = useState<string | null>(
    null
  )

  const {
    models,
    vendors,
    groupRatio,
    baseGroupRatio,
    groupRatioMode,
    userGroup,
    userGroupDiscount,
    usableGroup,
    endpointMap,
    autoGroups,
    modelOrder,
    isLoading,
    priceRate,
    usdExchangeRate,
  } = usePricingData()

  const { data: groupIcons } = useQuery({
    queryKey: ['user-groups'],
    enabled: signedIn,
    queryFn: async () => requireServerSuccess(await getUserGroups()),
    select: (res) => {
      const icons: Record<string, string> = {}
      if (!res.success || !res.data) return icons
      for (const [group, info] of Object.entries(res.data)) {
        if (typeof info.icon === 'string' && info.icon.trim()) {
          icons[group] = info.icon.trim()
        }
      }
      return icons
    },
  })

  const {
    searchInput,
    sortBy,
    vendorFilter,
    groupFilter,
    quotaTypeFilter,
    endpointTypeFilter,
    tagFilter,
    tokenUnit,
    viewMode,
    showRechargePrice,
    setSearchInput,
    setSortBy,
    setVendorFilter,
    setGroupFilter,
    setQuotaTypeFilter,
    setEndpointTypeFilter,
    setTagFilter,
    setTokenUnit,
    setViewMode,
    setShowRechargePrice,
    filteredModels,
    hasActiveFilters,
    activeFilterCount,
    availableTags,
    clearFilters,
    clearSearch,
  } = useFilters(models || [], modelOrder)

  const handleModelClick = useCallback((modelName: string) => {
    setSelectedModelName(modelName)
  }, [])

  const selectedModel = useMemo(
    () =>
      selectedModelName
        ? (models || []).find(
            (model) => model.model_name === selectedModelName
          ) || null
        : null,
    [models, selectedModelName]
  )

  const availableGroups = useMemo(
    () =>
      Object.keys(usableGroup || {}).filter(
        (g) => !EXCLUDED_GROUPS.includes(g)
      ),
    [usableGroup]
  )

  const vendorCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const model of models || []) {
      if (model.vendor_name) {
        counts.set(model.vendor_name, (counts.get(model.vendor_name) ?? 0) + 1)
      }
    }
    return counts
  }, [models])

  const activeVendors = useMemo(
    () =>
      (vendors || []).filter(
        (vendor) => (vendorCounts.get(vendor.name) ?? 0) > 0
      ),
    [vendors, vendorCounts]
  )

  const handleClearAll = useCallback(() => {
    clearFilters()
    clearSearch()
  }, [clearFilters, clearSearch])

  const renderPricingContent = () => {
    if (filteredModels.length === 0) {
      return (
        <EmptyState
          searchQuery={searchInput}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={handleClearAll}
        />
      )
    }

    if (viewMode === VIEW_MODES.CARD) {
      return (
        <ModelCardGrid
          models={filteredModels}
          onModelClick={handleModelClick}
          priceRate={priceRate}
          usdExchangeRate={usdExchangeRate}
          tokenUnit={tokenUnit}
          showRechargePrice={showRechargePrice}
          selectedGroup={groupFilter}
        />
      )
    }

    return (
      <PricingTable
        models={filteredModels}
        priceRate={priceRate}
        usdExchangeRate={usdExchangeRate}
        tokenUnit={tokenUnit}
        showRechargePrice={showRechargePrice}
        selectedGroup={groupFilter}
        onModelClick={handleModelClick}
      />
    )
  }

  const searchControl = (
    <SearchBar
      value={searchInput}
      onChange={setSearchInput}
      onClear={clearSearch}
      placeholder={t('Search model name, provider, endpoint, or tag...')}
      className={signedIn ? 'w-full sm:w-72 lg:w-80' : 'mx-auto mt-5 max-w-xl'}
    />
  )

  if (isLoading) {
    return (
      <PricingShell signedIn={signedIn} title={t('Model Square')}>
        <LoadingSkeleton viewMode={viewMode} compact={signedIn} />
      </PricingShell>
    )
  }

  const vendorTabs =
    activeVendors.length > 0 ? (
      <div
        role='group'
        aria-label={t('All Vendors')}
        className='hover-scrollbar bg-muted/45 inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl p-1'
      >
        <button
          type='button'
          aria-pressed={vendorFilter === FILTER_ALL}
          onClick={() => setVendorFilter(FILTER_ALL)}
          className={cn(
            'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-all',
            vendorFilter === FILTER_ALL
              ? 'bg-background text-foreground ring-border/60 shadow-2xs ring-1'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          <LayoutGrid className='size-3.5' aria-hidden='true' />
          <span>{t('All Vendors')}</span>
          <span
            className={cn(
              'rounded px-1 py-0.5 font-mono text-[10.5px] leading-none tabular-nums',
              vendorFilter === FILTER_ALL
                ? 'bg-muted text-foreground'
                : 'bg-background/60 text-muted-foreground'
            )}
          >
            {models?.length || 0}
          </span>
        </button>
        {activeVendors.map((vendor) => {
          const active = vendorFilter === vendor.name
          const count = vendorCounts.get(vendor.name) ?? 0
          return (
            <button
              key={vendor.id}
              type='button'
              aria-pressed={active}
              onClick={() => setVendorFilter(active ? FILTER_ALL : vendor.name)}
              className={cn(
                'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-all',
                active
                  ? 'bg-background text-foreground ring-border/60 shadow-2xs ring-1'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {vendor.icon ? (
                <span className='flex size-4 shrink-0 items-center justify-center'>
                  {getLobeIcon(vendor.icon, 15)}
                </span>
              ) : null}
              <span>{vendor.name}</span>
              <span
                className={cn(
                  'rounded px-1 py-0.5 font-mono text-[10.5px] leading-none tabular-nums',
                  active
                    ? 'bg-muted text-foreground'
                    : 'bg-background/60 text-muted-foreground'
                )}
              >
                {count}
              </span>
            </button>
          )
        })}
      </div>
    ) : null

  const groupPills =
    availableGroups.length > 0 ? (
      <div
        role='group'
        aria-label={t('Groups')}
        className='hover-scrollbar flex min-w-0 items-center gap-1.5 overflow-x-auto'
      >
        <span className='text-muted-foreground inline-flex shrink-0 items-center gap-1 text-xs font-medium'>
          <Layers className='size-3.5' aria-hidden='true' />
          {t('Groups')}
        </span>
        {signedIn && userGroup && userGroupDiscount !== 1 && (
          <span
            title={t(
              'Your user group {{userGroup}} applies a {{discount}}x discount to pricing group ratios',
              {
                userGroup,
                discount:
                  formatRatioCompact(userGroupDiscount) ?? userGroupDiscount,
              }
            )}
            className='inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 text-xs font-medium text-emerald-700 tabular-nums dark:text-emerald-300'
          >
            <span>{userGroup}</span>
            <span className='font-mono text-[11px]'>
              {formatRatioCompact(userGroupDiscount)}x
            </span>
          </span>
        )}
        <button
          type='button'
          aria-pressed={groupFilter === FILTER_ALL}
          onClick={() => setGroupFilter(FILTER_ALL)}
          className={cn(
            'inline-flex h-7 shrink-0 items-center rounded-lg border px-2.5 text-xs font-medium transition-colors',
            groupFilter === FILTER_ALL
              ? 'border-foreground/25 bg-background text-foreground shadow-2xs'
              : 'text-muted-foreground hover:border-border hover:bg-background/70 hover:text-foreground border-transparent'
          )}
        >
          {t('All Groups')}
        </button>
        {availableGroups.map((group) => {
          const active = groupFilter === group
          const ratio = groupRatio?.[group]
          const baseRatio = baseGroupRatio?.[group]
          const ratioMode = groupRatioMode?.[group]
          const ratioLabel = formatRatioCompact(ratio)
          const iconName = resolveGroupIconName(group, groupIcons)
          const rawDescription: unknown = usableGroup?.[group]
          const description =
            typeof rawDescription === 'string'
              ? rawDescription
              : (rawDescription as { desc?: string } | undefined)?.desc
          let breakdownNote = ''
          if (ratioLabel) {
            if (ratioMode === 'override') {
              breakdownNote = `${ratioLabel}x (${t('Special override')})`
            } else if (
              userGroup &&
              userGroupDiscount !== 1 &&
              baseRatio != null
            ) {
              breakdownNote = `${ratioLabel}x (${userGroup} ${formatRatioCompact(userGroupDiscount)}x × ${group} ${formatRatioCompact(baseRatio)}x)`
            } else {
              breakdownNote = `${ratioLabel}x`
            }
          }
          const tooltipTitle = [
            description ? `${group} — ${description}` : group,
            breakdownNote,
          ]
            .filter(Boolean)
            .join(' · ')

          return (
            <button
              key={group}
              type='button'
              aria-pressed={active}
              title={tooltipTitle}
              onClick={() => setGroupFilter(active ? FILTER_ALL : group)}
              className={cn(
                'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors',
                active
                  ? 'border-foreground/25 bg-background text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:border-border hover:bg-background/70 hover:text-foreground border-transparent'
              )}
            >
              {iconName ? (
                <span className='flex size-3.5 shrink-0 items-center justify-center'>
                  {getLobeIcon(iconName, 14)}
                </span>
              ) : null}
              <span>{group}</span>
              {ratioLabel ? (
                <GroupMultiplierBadge
                  ratio={ratio}
                  label={ratioLabel}
                  className='h-4 min-w-0 px-1.5 text-[10px]! leading-none [&_span]:text-[10px]!'
                />
              ) : null}
            </button>
          )
        })}
      </div>
    ) : null

  return (
    <PricingShell
      signedIn={signedIn}
      title={t('Model Square')}
      headerActions={signedIn ? searchControl : undefined}
    >
      <div className='space-y-4 pb-8'>
        {!signedIn && (
          <header className='mx-auto max-w-3xl pt-4 pb-2 text-center sm:pt-8'>
            <h1 className='font-serif text-3xl font-medium tracking-[-0.02em] sm:text-5xl'>
              {t('Model Square')}
            </h1>
            <p className='text-muted-foreground mt-3 text-sm sm:text-base'>
              {t('This site currently has {{count}} models enabled', {
                count: models?.length || 0,
              })}
            </p>
            <p className='text-muted-foreground/80 mx-auto mt-1.5 max-w-2xl text-xs leading-relaxed sm:text-sm'>
              {t(
                'Discover curated AI models, compare pricing and capabilities, and choose the right model for every scenario.'
              )}
            </p>
            {searchControl}
          </header>
        )}

        <main className='min-w-0 space-y-4'>
          <PricingToolbar
            filteredCount={filteredModels.length}
            totalCount={models?.length}
            sortBy={sortBy}
            onSortChange={setSortBy}
            tokenUnit={tokenUnit}
            onTokenUnitChange={setTokenUnit}
            showRechargePrice={showRechargePrice}
            onRechargePriceChange={setShowRechargePrice}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            quotaTypeFilter={quotaTypeFilter}
            endpointTypeFilter={endpointTypeFilter}
            vendorFilter={vendorFilter}
            groupFilter={groupFilter}
            tagFilter={tagFilter}
            onQuotaTypeChange={setQuotaTypeFilter}
            onEndpointTypeChange={setEndpointTypeFilter}
            onVendorChange={setVendorFilter}
            onGroupChange={setGroupFilter}
            onTagChange={setTagFilter}
            vendors={vendors || []}
            groups={availableGroups}
            groupRatios={groupRatio}
            groupIcons={groupIcons}
            tags={availableTags}
            models={models || []}
            hasActiveFilters={hasActiveFilters}
            activeFilterCount={activeFilterCount}
            onClearFilters={clearFilters}
            vendorTabs={vendorTabs}
            groupPills={groupPills}
          />

          {renderPricingContent()}
        </main>
      </div>

      {selectedModel && (
        <ModelDetailsDrawer
          open={Boolean(selectedModel)}
          onOpenChange={(open) => {
            if (!open) setSelectedModelName(null)
          }}
          model={selectedModel}
          groupRatio={groupRatio || {}}
          usableGroup={usableGroup || {}}
          endpointMap={
            (endpointMap as Record<
              string,
              { path?: string; method?: string }
            >) || {}
          }
          autoGroups={autoGroups || []}
          priceRate={priceRate ?? 1}
          usdExchangeRate={usdExchangeRate ?? 1}
          tokenUnit={tokenUnit}
          showRechargePrice={showRechargePrice}
        />
      )}
    </PricingShell>
  )
}
