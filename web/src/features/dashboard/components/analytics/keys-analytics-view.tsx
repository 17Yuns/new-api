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
import { Coins, KeyRound, Layers, Percent } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { ModelLogo } from '@/features/dashboard/components/model-logo'
import { safeDivide } from '@/features/dashboard/lib'
import { getDashboardChartColors } from '@/features/dashboard/lib/charts'
import type { FlowQuotaDataItem } from '@/features/dashboard/types'
import { toIntlLocale } from '@/i18n/languages'
import { formatCompactNumber, formatNumber, formatQuota } from '@/lib/format'
import { cn } from '@/lib/utils'

type KeySortMetric = 'quota' | 'count' | 'tokens'

const SORT_OPTIONS: readonly { value: KeySortMetric; labelKey: string }[] = [
  { value: 'quota', labelKey: 'Spend' },
  { value: 'count', labelKey: 'Calls' },
  { value: 'tokens', labelKey: 'Tokens' },
]

interface KeysAnalyticsViewProps {
  flowData: FlowQuotaDataItem[]
  loading?: boolean
}

export function KeysAnalyticsView(props: KeysAnalyticsViewProps) {
  const { t, i18n } = useTranslation()
  const [sortMetric, setSortMetric] = useState<KeySortMetric>('quota')
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  const { keys, groups, pairs, totalQuota } = useMemo(() => {
    const keyMap = new Map<
      string,
      {
        id: string
        name: string
        groups: Set<string>
        quota: number
        count: number
        tokens: number
      }
    >()
    const groupMap = new Map<
      string,
      { group: string; quota: number; count: number; tokens: number }
    >()
    const pairMap = new Map<
      string,
      { keyName: string; model: string; quota: number; count: number }
    >()

    let quotaSum = 0
    for (const row of props.flowData) {
      const q = Number(row.quota) || 0
      const c = Number(row.count) || 0
      const tok = Number(row.token_used) || 0
      quotaSum += q

      const keyId = String(row.token_id ?? row.token_name ?? 'unknown')
      const keyName =
        row.token_name || (row.token_id ? `#${row.token_id}` : t('Unknown'))
      const groupName = row.use_group || 'default'
      const modelName = row.model_name || 'Unknown'

      const existingKey = keyMap.get(keyId) ?? {
        id: keyId,
        name: keyName,
        groups: new Set<string>(),
        quota: 0,
        count: 0,
        tokens: 0,
      }
      existingKey.groups.add(groupName)
      existingKey.quota += q
      existingKey.count += c
      existingKey.tokens += tok
      keyMap.set(keyId, existingKey)

      const existingGroup = groupMap.get(groupName) ?? {
        group: groupName,
        quota: 0,
        count: 0,
        tokens: 0,
      }
      existingGroup.quota += q
      existingGroup.count += c
      existingGroup.tokens += tok
      groupMap.set(groupName, existingGroup)

      const pairId = `${keyId}::${modelName}`
      const existingPair = pairMap.get(pairId) ?? {
        keyName,
        model: modelName,
        quota: 0,
        count: 0,
      }
      existingPair.quota += q
      existingPair.count += c
      pairMap.set(pairId, existingPair)
    }

    const keyPalette = getDashboardChartColors(keyMap.size + 1)
    const sortedKeys = [...keyMap.values()]
      .sort((a, b) => b[sortMetric] - a[sortMetric])
      .map((entry, idx) => ({
        ...entry,
        groupList: [...entry.groups],
        color: keyPalette[idx % keyPalette.length],
      }))

    const groupPalette = getDashboardChartColors(groupMap.size + 2)
    const sortedGroups = [...groupMap.values()]
      .sort((a, b) => b.quota - a.quota)
      .map((entry, idx) => ({
        ...entry,
        color: groupPalette[(idx + 2) % groupPalette.length],
      }))

    const sortedPairs = [...pairMap.values()]
      .sort((a, b) => b.quota - a.quota)
      .slice(0, 8)

    return {
      keys: sortedKeys,
      groups: sortedGroups,
      pairs: sortedPairs,
      totalQuota: quotaSum,
    }
  }, [props.flowData, sortMetric, t])

  const totalMetric = keys.reduce((sum, item) => sum + item[sortMetric], 0)
  const topKey = keys[0]
  const topKeyShare =
    topKey && totalQuota > 0 ? (topKey.quota / totalQuota) * 100 : 0
  const avgPerKey = safeDivide(totalQuota, Math.max(1, keys.length))

  const kpis = [
    {
      key: 'active-keys',
      title: t('Active Keys'),
      icon: KeyRound,
      value: formatNumber(keys.length, locale),
      sub: t('API Keys'),
    },
    {
      key: 'top-share',
      title: t('Top Key Share'),
      icon: Percent,
      value: `${topKeyShare.toFixed(1)}%`,
      sub: topKey?.name ?? '--',
    },
    {
      key: 'active-groups',
      title: t('Active Groups'),
      icon: Layers,
      value: formatNumber(groups.length, locale),
      sub: groups.map((g) => g.group).join(' · ') || '--',
    },
    {
      key: 'avg-key',
      title: t('Avg per Key'),
      icon: Coins,
      value: formatQuota(Math.round(avgPerKey)),
      sub: t('Spend'),
    },
  ]

  let keysBody: React.ReactNode
  if (props.loading) {
    keysBody = (
      <div className='divide-border/60 divide-y'>
        {Array.from({ length: 5 }, (_, idx) => (
          <div key={idx} className='space-y-2 px-5 py-3.5'>
            <Skeleton className='h-4 w-44' />
            <Skeleton className='h-1.5 w-full rounded-full' />
          </div>
        ))}
      </div>
    )
  } else if (keys.length === 0) {
    keysBody = (
      <div className='text-muted-foreground py-16 text-center text-xs'>
        {t('No usage data for this period')}
      </div>
    )
  } else {
    keysBody = (
      <div className='divide-border/60 divide-y'>
        {keys.map((row) => {
          const share =
            totalMetric > 0 ? (row[sortMetric] / totalMetric) * 100 : 0
          let primaryDisplay = formatQuota(row.quota)
          if (sortMetric === 'count') {
            primaryDisplay = formatNumber(row.count, locale)
          } else if (sortMetric === 'tokens') {
            primaryDisplay = formatCompactNumber(row.tokens, locale)
          }

          return (
            <div
              key={row.id}
              className='hover:bg-muted/35 px-5 py-3.5 transition-colors'
            >
              <div className='flex items-center justify-between gap-3'>
                <div className='flex min-w-0 items-center gap-2'>
                  <span
                    className='size-2.5 shrink-0 rounded-full'
                    style={{ backgroundColor: row.color }}
                    aria-hidden='true'
                  />
                  <span className='text-foreground truncate text-[13.5px] font-medium'>
                    {row.name}
                  </span>
                  {row.groupList.map((grp) => (
                    <span
                      key={grp}
                      className='bg-muted text-muted-foreground shrink-0 rounded px-1.5 py-0.5 font-mono text-[10.5px]'
                    >
                      {grp}
                    </span>
                  ))}
                </div>
                <div className='flex shrink-0 items-baseline gap-2.5 tabular-nums'>
                  <span className='text-foreground font-mono text-[13.5px] font-semibold'>
                    {primaryDisplay}
                  </span>
                  <span className='text-muted-foreground w-10 text-right font-mono text-[11px]'>
                    {share.toFixed(1)}%
                  </span>
                </div>
              </div>

              <div className='bg-muted mt-2 h-1.5 w-full overflow-hidden rounded-full'>
                <div
                  className='h-full rounded-full transition-[width] duration-300'
                  style={{
                    width: `${Math.max(share, 1.5)}%`,
                    backgroundColor: row.color,
                  }}
                />
              </div>

              <div className='text-muted-foreground mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tabular-nums'>
                <span>
                  {t('Spend')}:{' '}
                  <span className='text-foreground/80 font-mono'>
                    {formatQuota(row.quota)}
                  </span>
                </span>
                <span>
                  {t('Calls')}:{' '}
                  <span className='text-foreground/80 font-mono'>
                    {formatNumber(row.count, locale)}
                  </span>
                </span>
                <span>
                  {t('Tokens')}:{' '}
                  <span className='text-foreground/80 font-mono'>
                    {formatCompactNumber(row.tokens, locale)}
                  </span>
                </span>
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  let groupsBody: React.ReactNode
  if (props.loading) {
    groupsBody = (
      <div className='space-y-3 p-5'>
        <Skeleton className='h-10 w-full' />
        <Skeleton className='h-10 w-full' />
      </div>
    )
  } else if (groups.length === 0) {
    groupsBody = (
      <div className='text-muted-foreground py-10 text-center text-xs'>
        {t('No usage data for this period')}
      </div>
    )
  } else {
    groupsBody = (
      <div className='divide-border/60 divide-y'>
        {groups.map((g) => {
          const share = totalQuota > 0 ? (g.quota / totalQuota) * 100 : 0
          return (
            <div key={g.group} className='px-5 py-3'>
              <div className='flex items-center justify-between gap-2'>
                <span className='text-foreground font-mono text-[13px] font-medium'>
                  {g.group}
                </span>
                <div className='flex items-baseline gap-2 tabular-nums'>
                  <span className='text-foreground font-mono text-[13px] font-semibold'>
                    {formatQuota(g.quota)}
                  </span>
                  <span className='text-muted-foreground font-mono text-[11px]'>
                    {share.toFixed(1)}%
                  </span>
                </div>
              </div>
              <div className='bg-muted mt-2 h-1.5 w-full overflow-hidden rounded-full'>
                <div
                  className='h-full rounded-full'
                  style={{
                    width: `${Math.max(share, 1.5)}%`,
                    backgroundColor: g.color,
                  }}
                />
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  let pairsBody: React.ReactNode
  if (props.loading) {
    pairsBody = (
      <div className='space-y-2.5 p-5'>
        {Array.from({ length: 4 }, (_, idx) => (
          <Skeleton key={idx} className='h-6 w-full' />
        ))}
      </div>
    )
  } else if (pairs.length === 0) {
    pairsBody = (
      <div className='text-muted-foreground py-10 text-center text-xs'>
        {t('No usage data for this period')}
      </div>
    )
  } else {
    pairsBody = (
      <div className='divide-border/60 divide-y'>
        {pairs.map((pair) => (
          <div
            key={`${pair.keyName}-${pair.model}`}
            className='flex items-center justify-between gap-3 px-5 py-2.5 text-xs'
          >
            <div className='flex min-w-0 items-center gap-1.5'>
              <span className='text-foreground shrink-0 font-medium'>
                {pair.keyName}
              </span>
              <span className='text-muted-foreground shrink-0'>→</span>
              <ModelLogo modelName={pair.model} size={14} />
              <span className='text-muted-foreground truncate font-mono'>
                {pair.model}
              </span>
            </div>
            <span className='text-foreground shrink-0 font-mono font-semibold tabular-nums'>
              {formatQuota(pair.quota)}
            </span>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className='space-y-4'>
      <div className='grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4'>
        {kpis.map((card) => {
          const Icon = card.icon
          return (
            <div
              key={card.key}
              className='bg-card border-border flex min-w-0 flex-col justify-between rounded-xl border px-5 py-4'
            >
              <div className='flex items-center justify-between gap-2'>
                <span className='text-muted-foreground truncate text-[13px] font-medium'>
                  {card.title}
                </span>
                <Icon
                  className='text-muted-foreground/65 size-4 shrink-0 stroke-[1.6]'
                  aria-hidden='true'
                />
              </div>
              {props.loading ? (
                <div className='mt-2.5 space-y-2'>
                  <Skeleton className='h-7 w-20' />
                  <Skeleton className='h-3.5 w-28' />
                </div>
              ) : (
                <>
                  <div className='text-foreground mt-2 truncate font-mono text-[24px] leading-tight font-semibold tracking-[-0.02em] tabular-nums'>
                    {card.value}
                  </div>
                  <div className='text-muted-foreground mt-2 truncate text-xs'>
                    {card.sub}
                  </div>
                </>
              )}
            </div>
          )
        })}
      </div>

      <div className='grid gap-4 xl:grid-cols-12'>
        {/* Spend by API Key */}
        <div className='bg-card border-border overflow-hidden rounded-xl border xl:col-span-7'>
          <div className='border-border/70 flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3.5'>
            <h3 className='text-foreground text-[14px] font-medium'>
              {t('Spend by API Key')}
            </h3>
            <div className='bg-muted/70 border-border/60 inline-flex h-8 items-center rounded-lg border p-0.5'>
              {SORT_OPTIONS.map((opt) => {
                const active = sortMetric === opt.value
                return (
                  <button
                    key={opt.value}
                    type='button'
                    onClick={() => setSortMetric(opt.value)}
                    className={cn(
                      'h-7 rounded-md px-2.5 text-xs font-medium transition-all',
                      active
                        ? 'bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {t(opt.labelKey)}
                  </button>
                )
              })}
            </div>
          </div>
          {keysBody}
        </div>

        {/* Spend by Group + Key × Model Attribution */}
        <div className='space-y-4 xl:col-span-5'>
          <div className='bg-card border-border overflow-hidden rounded-xl border'>
            <div className='border-border/70 border-b px-5 py-3.5'>
              <h3 className='text-foreground text-[14px] font-medium'>
                {t('Spend by Group')}
              </h3>
            </div>
            {groupsBody}
          </div>

          <div className='bg-card border-border overflow-hidden rounded-xl border'>
            <div className='border-border/70 border-b px-5 py-3.5'>
              <h3 className='text-foreground text-[14px] font-medium'>
                {t('Key × Model Attribution')}
              </h3>
            </div>
            {pairsBody}
          </div>
        </div>
      </div>
    </div>
  )
}
