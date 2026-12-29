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
import { Link } from '@tanstack/react-router'
import { ArrowUpRight, LayoutGrid, Layers, Lock } from 'lucide-react'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { GroupMultiplierBadge } from '@/components/group-badge'
import {
  AuthenticatedLayout,
  PublicLayout,
  SectionPageLayout,
} from '@/components/layout'
import { PageTransition } from '@/components/page-transition'
import { UserGroupBadge } from '@/components/user-group-badge'
import { toIntlLocale } from '@/i18n/languages'
import { getUserGroups } from '@/lib/api'
import { getCurrencyLabel } from '@/lib/currency'
import {
  formatGroupAccessUnmetReason,
  hasBalanceOrTopupUnmet,
} from '@/lib/group-access-rule'
import { getLobeIcon } from '@/lib/lobe-icon'
import { resolveModelProvider } from '@/lib/model-provider'
import { requireServerSuccess } from '@/lib/server-error-message'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'
import { useSystemConfigStore } from '@/stores/system-config-store'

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
import {
  formatCompactMultiplier,
  formatRatioBreakdown,
  formatRatioValue,
  getDiscountSavingsPercent,
} from './lib/model-helpers'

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
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const userId = useAuthStore((s) => s.auth.user?.id)
  const signedIn = userId != null
  const currency = useSystemConfigStore((s) => s.config.currency)
  const currencyLabel =
    currency.quotaDisplayType === 'TOKENS' ? 'USD' : getCurrencyLabel()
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
    userGroupTopupRatio,
    usableGroup,
    groupAccess,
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
  }, [setSelectedModelName])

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
        sortBy={sortBy}
        onSortChange={setSortBy}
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

  const userSavingsPercent = getDiscountSavingsPercent(userGroupDiscount, 1)
  const userDiscountText = formatCompactMultiplier(userGroupDiscount) ?? '1x'
  const userTopupText = formatCompactMultiplier(userGroupTopupRatio) ?? '1x'
  const hasTierPerksBar = Boolean(signedIn && userGroup)

  const tierBenefitsBar = hasTierPerksBar ? (
    <div className='border-border/75 bg-card/85 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border px-3.5 py-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]'>
      <div className='flex min-w-0 flex-wrap items-center gap-2 text-xs'>
        <span className='text-muted-foreground font-medium'>
          {t('Current tier')}
        </span>
        <UserGroupBadge group={userGroup} size='sm' />

        <span
          title={
            userGroupDiscount !== 1
              ? t(
                  'Your user group {{userGroup}} applies a {{discount}}x discount to pricing group ratios',
                  {
                    userGroup,
                    discount:
                      formatRatioValue(userGroupDiscount) ??
                      String(userGroupDiscount),
                  }
                )
              : undefined
          }
          className={cn(
            'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums',
            userGroupDiscount < 1 &&
              'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
            userGroupDiscount > 1 &&
              'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
            userGroupDiscount === 1 &&
              'border-border/70 bg-muted/45 text-muted-foreground'
          )}
        >
          <span className='font-sans'>{t('Discount ratio')}</span>
          <span>{userDiscountText}</span>
        </span>

        {userSavingsPercent != null && (
          <span className='inline-flex items-center rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 tabular-nums dark:bg-emerald-500/20 dark:text-emerald-300'>
            {t('Save {{percent}}%', { percent: userSavingsPercent })}
          </span>
        )}

        {userGroupDiscount === 1 && (
          <span className='text-muted-foreground hidden sm:inline'>
            {t('Standard rate')}
          </span>
        )}

        {userGroupTopupRatio !== 1 && (
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums',
              showRechargePrice
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-border/70 bg-muted/40 text-muted-foreground'
            )}
          >
            <span className='font-sans'>{t('Top-up ratio')}</span>
            <span>{userTopupText}</span>
          </span>
        )}

        {userGroupDiscount < 1 && (
          <span className='text-muted-foreground hidden xl:inline'>
            · {t('Prices below reflect your current group discount')}
          </span>
        )}
      </div>

      <div className='flex shrink-0 items-center gap-2.5 text-xs'>
        <span className='border-border/65 bg-muted/40 text-muted-foreground hidden rounded-md border px-2 py-0.5 font-mono text-[11px] sm:inline-flex'>
          {showRechargePrice ? t('Recharge') : t('Standard')} · {currencyLabel}
        </span>
        <Link
          to='/profile'
          className='text-muted-foreground hover:text-foreground inline-flex items-center gap-1 font-medium transition-colors'
        >
          <span>{t('View tier benefits')}</span>
          <ArrowUpRight className='size-3.5' aria-hidden='true' />
        </Link>
      </div>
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
          const ratioLabel = formatCompactMultiplier(ratio) ?? undefined
          const iconName = resolveGroupIconName(group, groupIcons)
          const rawDescription: unknown = usableGroup?.[group]
          const description =
            typeof rawDescription === 'string'
              ? rawDescription
              : (rawDescription as { desc?: string } | undefined)?.desc
          const breakdown = formatRatioBreakdown({
            group,
            baseRatio,
            mode: ratioMode,
            userGroup,
            userGroupDiscount,
            specialOverrideLabel: t('Special override'),
          })
          let breakdownNote = ''
          if (ratioLabel) {
            breakdownNote = breakdown
              ? `${ratioLabel} (${breakdown})`
              : ratioLabel
          }
          const accessStatus = groupAccess?.[group]
          const isLocked = Boolean(accessStatus && !accessStatus.allowed)
          const lockReason = isLocked
            ? formatGroupAccessUnmetReason(accessStatus, locale, t, signedIn)
            : null
          const tooltipTitle = [
            description ? `${group} — ${description}` : group,
            breakdownNote,
            lockReason ? `${t('Locked')}: ${lockReason}` : '',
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
                  : 'text-muted-foreground hover:border-border hover:bg-background/70 hover:text-foreground border-transparent',
                isLocked && !active && 'border-warning/30 bg-warning/5'
              )}
            >
              {isLocked ? (
                <Lock
                  className='text-warning size-3 shrink-0'
                  aria-hidden='true'
                />
              ) : null}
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

  const activeLockedGroupAccess =
    groupFilter !== FILTER_ALL &&
    groupAccess?.[groupFilter] &&
    !groupAccess[groupFilter].allowed
      ? groupAccess[groupFilter]
      : null
  const activeLockedGroupReason = activeLockedGroupAccess
    ? formatGroupAccessUnmetReason(
        activeLockedGroupAccess,
        locale,
        t,
        signedIn
      )
    : null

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
          {tierBenefitsBar}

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

          {activeLockedGroupAccess && (
            <div className='border-warning/35 bg-warning/10 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs'>
              <div className='flex min-w-0 items-center gap-2'>
                <Lock
                  className='text-warning size-3.5 shrink-0'
                  aria-hidden='true'
                />
                <span className='text-foreground font-medium'>
                  {t('Group {{group}} is currently locked', {
                    group: groupFilter,
                  })}
                </span>
                {activeLockedGroupReason && (
                  <span className='text-muted-foreground'>
                    · {activeLockedGroupReason}
                  </span>
                )}
              </div>
              {signedIn &&
                hasBalanceOrTopupUnmet(activeLockedGroupAccess) && (
                  <Link
                    to='/wallet'
                    className='text-primary inline-flex shrink-0 items-center gap-1 font-medium hover:underline'
                  >
                    <span>{t('Top up to unlock')}</span>
                    <ArrowUpRight className='size-3.5' aria-hidden='true' />
                  </Link>
                )}
            </div>
          )}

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
          baseGroupRatio={baseGroupRatio}
          groupRatioMode={groupRatioMode}
          userGroup={userGroup}
          userGroupDiscount={userGroupDiscount}
          selectedGroup={groupFilter}
          usableGroup={usableGroup || {}}
          groupAccess={groupAccess}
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
