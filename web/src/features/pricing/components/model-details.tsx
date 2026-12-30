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
import { useNavigate, useParams, useSearch } from '@tanstack/react-router'
import {
  ArrowLeft,
  CalendarClock,
  ChevronRight,
  Code2,
  FileText,
  HeartPulse,
  Info,
  Layers,
  Lock,
  Maximize2,
  Sparkles,
  Timer,
  Zap,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { StaticDataTable } from '@/components/data-table'
import { sideDrawerContentClassName } from '@/components/drawer-layout'
import { GroupBadge } from '@/components/group-badge'
import {
  AuthenticatedLayout,
  PublicLayout,
  SectionPageLayout,
} from '@/components/layout'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { getPerfMetrics } from '@/features/performance-metrics/api'
import {
  formatLatency,
  formatThroughput,
  formatUptimePct,
  getSuccessRateTextClass,
} from '@/features/performance-metrics/lib/format'
import { PluginIcon } from '@/features/task-plugins/components/plugin-icon'
import { useStatus } from '@/hooks/use-status'
import { toIntlLocale } from '@/i18n/languages'
import type { BillingCurrencyType } from '@/lib/currency'
import {
  formatGroupAccessUnmetReason,
  type GroupAccessEvalResult,
} from '@/lib/group-access-rule'
import { getLobeIcon } from '@/lib/lobe-icon'
import { resolveModelProvider } from '@/lib/model-provider'
import { requireServerSuccess } from '@/lib/server-error-message'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'
import { useSystemConfigStore } from '@/stores/system-config-store'

import { DEFAULT_TOKEN_UNIT, FILTER_ALL } from '../constants'
import { useBillingTime } from '../hooks/use-billing-time'
import { usePricingData } from '../hooks/use-pricing-data'
import type { ParsedTaskTier, ParsedTier } from '../lib/billing-expr'
import { formatBillingCondition } from '../lib/billing-expression/condition-display'
import { getTierCachePricingMode } from '../lib/cache-pricing'
import {
  formatTaskUsageUnitPrice,
  getDynamicPriceEntries,
  getDynamicPriceUnitLabelKey,
  getDynamicPricingSummary,
  getDynamicPricingTiers,
  getTaskUsageQuantityUnitLabelKey,
  isDynamicPricingModel,
  isUnconfiguredTaskUsageModel,
  type DynamicPriceEntry,
} from '../lib/dynamic-price'
import { parseTags } from '../lib/filters'
import {
  formatCompactContext,
  formatCompactMultiplier,
  formatRatioBreakdown,
  getAvailableGroups,
  getConfiguredGroupRatio,
  getDiscountSavingsPercent,
  getDisplayGroupSelection,
  isTokenBasedModel,
  replaceModelInPath,
  resolveGroupIconName,
} from '../lib/model-helpers'
import {
  withBasePricing,
  withOrdinaryPricing,
  withPluginPricing,
} from '../lib/plugin-pricing'
import { formatFixedPrice, formatGroupPrice } from '../lib/price'
import {
  evaluateTaskUsageExamples,
  getTaskEnumFields,
  getTaskNumberFields,
} from '../lib/task-expr'
import { getTaskPricingDisplayTiers } from '../lib/task-matrix-display'
import {
  hasSimpleTaskPricing,
  taskPriceLabel,
  taskUsageUnitLabel,
  taskTierConditions,
  pricingDisplayFallbackKey,
} from '../lib/task-price-display'
import type {
  ModelCapability,
  PriceType,
  PricingModel,
  TokenUnit,
} from '../types'
import { DynamicPricingBreakdown } from './dynamic-pricing-breakdown'
import { ModelBillingModeBadge } from './model-billing-mode-badge'
import { ModelDetailsApi } from './model-details-api'
import { ModelDetailsPerformance } from './model-details-performance'

// ----------------------------------------------------------------------------
// Local UI helpers
// ----------------------------------------------------------------------------

function SectionTitle(props: {
  children: React.ReactNode
  aside?: React.ReactNode
}) {
  return (
    <div className='mb-2.5 flex flex-wrap items-baseline justify-between gap-2'>
      <h2 className='text-foreground text-[13px] font-semibold tracking-[-0.01em]'>
        {props.children}
      </h2>
      {props.aside && (
        <div className='text-muted-foreground/75 text-[11px]'>
          {props.aside}
        </div>
      )}
    </div>
  )
}

function DynamicPriceEntryLabel(props: { entry: DynamicPriceEntry }) {
  const { t, i18n } = useTranslation()
  if (props.entry.labelKind === 'schema') {
    return (
      <span className='break-words whitespace-normal'>
        {taskPriceLabel(
          props.entry.description,
          props.entry.shortLabel,
          i18n.language
        )}
      </span>
    )
  }
  return t(props.entry.shortLabel)
}

function UnconfiguredTaskPricingNotice(props: { model: PricingModel }) {
  const { t, i18n } = useTranslation()
  if (props.model.price_unavailable) {
    return (
      <p className='text-muted-foreground text-sm'>{t('No available price')}</p>
    )
  }
  const numberFields = getTaskNumberFields(props.model.billing_usage_schema)
  const enumFields = getTaskEnumFields(props.model.billing_usage_schema)

  return (
    <div className='bg-muted/20 flex flex-col gap-3 rounded-lg border p-3'>
      <p className='text-muted-foreground text-sm'>
        {t(
          'This model is billed by usage, but the administrator has not configured its pricing yet.'
        )}
      </p>
      {numberFields.length + enumFields.length > 0 ? (
        <dl className='grid gap-2 sm:grid-cols-2'>
          {numberFields.map(([field, definition]) => (
            <div
              key={field}
              className='flex items-baseline justify-between gap-3'
            >
              <dt className='text-sm'>
                {taskPriceLabel(definition.description, field, i18n.language)}
              </dt>
              <dd className='text-muted-foreground text-xs'>
                {taskUsageUnitLabel(
                  definition,
                  i18n.language,
                  t(getTaskUsageQuantityUnitLabelKey(definition.unit))
                )}
              </dd>
            </div>
          ))}
          {enumFields.map(([field, definition]) => (
            <div
              key={field}
              className='flex items-baseline justify-between gap-3'
            >
              <dt className='text-sm'>
                <code>{field}</code>
              </dt>
              <dd className='text-muted-foreground text-right text-xs'>
                {(definition.enum ?? []).join(', ')}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  )
}

const CAPABILITY_LABEL_KEYS: Record<ModelCapability, string> = {
  function_calling: 'Function calling',
  streaming: 'Streaming',
  vision: 'Vision',
  json_mode: 'JSON mode',
  structured_output: 'Structured output',
  reasoning: 'Reasoning',
  tools: 'Tools',
  system_prompt: 'System prompt',
  web_search: 'Web search',
  code_interpreter: 'Code interpreter',
  caching: 'Prompt caching',
  embeddings: 'Embeddings',
}

const MODALITY_LABEL_KEYS: Record<string, string> = {
  text: 'Text',
  image: 'Image',
  audio: 'Audio',
  video: 'Video',
  file: 'File',
}

const TOKEN_FORMAT = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 1,
})
const MODEL_DETAILS_SKELETON_KEYS = ['first', 'second', 'third', 'fourth']

function formatCatalogTokenCount(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return ''
  if (tokens >= 1_000_000) {
    return `${TOKEN_FORMAT.format(tokens / 1_000_000)}M`
  }
  if (tokens >= 1_000) {
    return `${TOKEN_FORMAT.format(tokens / 1_000)}K`
  }
  return TOKEN_FORMAT.format(tokens)
}

function formatCatalogYearMonth(value?: string): string {
  if (!value) return ''
  const [yearStr, monthStr] = value.split('-')
  const year = Number(yearStr)
  const month = Number(monthStr)
  if (!Number.isFinite(year) || !Number.isFinite(month)) return value
  const date = new Date(Date.UTC(year, month - 1, 1))
  return date.toLocaleString(undefined, { year: 'numeric', month: 'short' })
}

function normalizeCatalogItems(items?: readonly string[]): string[] {
  if (!items) return []
  return items.filter((item) => item.trim().length > 0)
}

function OverviewMetric(props: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  value: React.ReactNode
  valueClassName?: string
}) {
  const Icon = props.icon

  return (
    <div className='flex min-w-0 items-center gap-3 px-4 py-3'>
      <span className='bg-background/85 text-muted-foreground ring-border/55 dark:bg-muted/50 flex size-8 shrink-0 items-center justify-center rounded-xl shadow-[0_1px_2px_rgba(20,20,19,0.04)] ring-1 ring-inset dark:shadow-none'>
        <Icon className='size-3.5' />
      </span>
      <div className='min-w-0 flex-1'>
        <div className='text-muted-foreground/80 truncate text-[11px] font-medium'>
          {props.label}
        </div>
        <div
          className={cn(
            'text-foreground mt-0.5 truncate font-mono text-[15px] font-semibold tracking-[-0.02em] tabular-nums',
            props.valueClassName
          )}
        >
          {props.value}
        </div>
      </div>
    </div>
  )
}

function OverviewSummaryGrid(props: { model: PricingModel }) {
  const { t } = useTranslation()
  const metricsQuery = useQuery({
    queryKey: ['perf-metrics', props.model.model_name],
    queryFn: async () =>
      requireServerSuccess(await getPerfMetrics(props.model.model_name, 24)),
    staleTime: 60 * 1000,
  })

  const summary = metricsQuery.data?.data.summary
  if (!summary) {
    return null
  }

  const successRate = summary.success_rate ?? Number.NaN
  const avgTps = summary.avg_tps ?? 0
  const avgLatency = summary.avg_latency_ms ?? 0

  return (
    <div className='bg-muted/30 ring-border/50 divide-border/50 dark:bg-muted/20 grid divide-y overflow-hidden rounded-2xl ring-1 ring-inset sm:grid-cols-3 sm:divide-x sm:divide-y-0'>
      <OverviewMetric icon={Zap} label='TPS' value={formatThroughput(avgTps)} />
      <OverviewMetric
        icon={Timer}
        label={t('Average latency')}
        value={formatLatency(avgLatency)}
      />
      <OverviewMetric
        icon={HeartPulse}
        label={t('Success rate')}
        value={formatUptimePct(successRate)}
        valueClassName={getSuccessRateTextClass(successRate)}
      />
    </div>
  )
}

function CatalogPillList(props: { items: string[]; mono?: boolean }) {
  return (
    <div className='flex min-w-0 flex-wrap gap-1.5'>
      {props.items.map((item) => (
        <span
          key={item}
          className={cn(
            'bg-background/85 text-foreground/80 ring-border/55 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset dark:bg-muted/50',
            props.mono && 'font-mono text-[11.5px]'
          )}
        >
          {item}
        </span>
      ))}
    </div>
  )
}

function CatalogTextValue(props: { children: React.ReactNode }) {
  return (
    <span className='text-foreground min-w-0 truncate text-sm font-semibold'>
      {props.children}
    </span>
  )
}

function ModalityLabels(props: { items: string[] }) {
  const { t } = useTranslation()
  if (props.items.length === 0) return null

  return (
    <span className='inline-flex items-center gap-1 align-middle'>
      {props.items.map((item) => (
        <span key={item} className='font-medium'>
          {t(MODALITY_LABEL_KEYS[item] ?? item)}
        </span>
      ))}
    </span>
  )
}

function ModelBackendQuickStats(props: { model: PricingModel }) {
  const { t } = useTranslation()
  const model = props.model
  const inputModalities = normalizeCatalogItems(model.input_modalities)
  const outputModalities = normalizeCatalogItems(model.output_modalities)
  const contextLength = model.context_length ?? 0
  const maxOutput = model.max_output_tokens ?? 0
  const knowledgeCutoff = formatCatalogYearMonth(model.knowledge_cutoff)
  const releaseDate = formatCatalogYearMonth(model.release_date)

  const stats: {
    key: string
    icon: React.ComponentType<{ className?: string }>
    label: string
    value: React.ReactNode
    hint?: string
  }[] = []

  if (contextLength > 0) {
    stats.push({
      key: 'context',
      icon: Layers,
      label: t('Context'),
      value: formatCatalogTokenCount(contextLength),
      hint: t('Maximum input window'),
    })
  }

  if (maxOutput > 0) {
    stats.push({
      key: 'max-output',
      icon: Maximize2,
      label: t('Max output'),
      value: formatCatalogTokenCount(maxOutput),
      hint: t('Maximum tokens per response'),
    })
  }

  if (inputModalities.length > 0 || outputModalities.length > 0) {
    stats.push({
      key: 'modalities',
      icon: FileText,
      label: t('Modalities'),
      value: (
        <span className='inline-flex items-center gap-1'>
          <ModalityLabels items={inputModalities} />
          {inputModalities.length > 0 && outputModalities.length > 0 && (
            <span className='text-muted-foreground/40'>→</span>
          )}
          <ModalityLabels items={outputModalities} />
        </span>
      ),
    })
  }

  if (knowledgeCutoff) {
    stats.push({
      key: 'knowledge',
      icon: Sparkles,
      label: t('Knowledge cutoff'),
      value: knowledgeCutoff,
    })
  }

  if (releaseDate) {
    stats.push({
      key: 'release',
      icon: CalendarClock,
      label: t('Released'),
      value: releaseDate,
    })
  }

  if (stats.length === 0) return null

  return (
    <div className='bg-muted/30 ring-border/50 divide-border/45 dark:bg-muted/20 grid grid-cols-2 divide-x divide-y overflow-hidden rounded-2xl ring-1 ring-inset @md/details:grid-cols-3 @2xl/details:grid-cols-5'>
      {stats.map((stat) => {
        const Icon = stat.icon
        return (
          <div
            key={stat.key}
            className='flex min-w-0 flex-col gap-1 px-3.5 py-3'
          >
            <span className='text-muted-foreground/80 inline-flex min-w-0 items-center gap-1 text-[11px] font-medium'>
              <Icon className='size-3 shrink-0 opacity-75' />
              <span className='truncate'>{stat.label}</span>
            </span>
            <span className='text-foreground truncate font-mono text-sm font-semibold tabular-nums'>
              {stat.value}
            </span>
            {stat.hint && (
              <span className='text-muted-foreground/60 truncate text-[10.5px]'>
                {stat.hint}
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}

function ModelBackendSignalsSection(props: { model: PricingModel }) {
  const { t } = useTranslation()
  const capabilities = normalizeCatalogItems(props.model.capabilities)
  const inputModalities = normalizeCatalogItems(props.model.input_modalities)
  const outputModalities = normalizeCatalogItems(props.model.output_modalities)

  if (
    capabilities.length === 0 &&
    inputModalities.length === 0 &&
    outputModalities.length === 0
  ) {
    return null
  }

  return (
    <section>
      <SectionTitle>
        {t('Capabilities')} / {t('Supported modalities')}
      </SectionTitle>
      <div className='bg-muted/25 ring-border/50 dark:bg-muted/20 grid gap-3 rounded-2xl p-4 ring-1 ring-inset @2xl/details:grid-cols-[minmax(0,1.5fr)_minmax(240px,1fr)]'>
        {capabilities.length > 0 ? (
          <CatalogPillList
            items={capabilities.map((capability) =>
              t(
                CAPABILITY_LABEL_KEYS[capability as ModelCapability] ??
                  capability
              )
            )}
          />
        ) : (
          <div />
        )}
        {(inputModalities.length > 0 || outputModalities.length > 0) && (
          <div className='grid gap-2 sm:grid-cols-2'>
            {inputModalities.length > 0 && (
              <div className='bg-background/80 ring-border/50 dark:bg-muted/40 flex items-center justify-between gap-3 rounded-xl px-3 py-2 ring-1 ring-inset'>
                <span className='text-muted-foreground text-xs font-medium'>
                  {t('Input')}
                </span>
                <CatalogTextValue>
                  <ModalityLabels items={inputModalities} />
                </CatalogTextValue>
              </div>
            )}
            {outputModalities.length > 0 && (
              <div className='bg-background/80 ring-border/50 dark:bg-muted/40 flex items-center justify-between gap-3 rounded-xl px-3 py-2 ring-1 ring-inset'>
                <span className='text-muted-foreground text-xs font-medium'>
                  {t('Output')}
                </span>
                <CatalogTextValue>
                  <ModalityLabels items={outputModalities} />
                </CatalogTextValue>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

function getEndpointMethodBadgeClass(method: string): string {
  const upper = method.toUpperCase()
  if (upper === 'POST') {
    return 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/18 dark:text-emerald-300'
  }
  if (upper === 'GET') {
    return 'bg-sky-500/12 text-sky-700 dark:bg-sky-500/18 dark:text-sky-300'
  }
  return 'bg-muted text-muted-foreground'
}

function ModelEndpointsSection(props: {
  model: PricingModel
  endpoints: string[]
  endpointMap: Record<string, { path?: string; method?: string }>
  onOpenApiTab: (endpointType?: string) => void
}) {
  const { t } = useTranslation()
  const { status } = useStatus()

  const baseUrl = useMemo(() => {
    const candidate =
      (status as Record<string, unknown> | null)?.server_address ??
      (status as Record<string, unknown> | null)?.serverAddress ??
      (status?.data as Record<string, unknown> | undefined)?.server_address ??
      (status?.data as Record<string, unknown> | undefined)?.serverAddress
    if (candidate && typeof candidate === 'string') {
      return candidate.replace(/\/$/, '')
    }
    if (typeof window !== 'undefined') return window.location.origin
    return ''
  }, [status])

  const items = useMemo(
    () =>
      props.endpoints.map((type) => {
        const info = props.endpointMap[type]
        const rawPath = info?.path ?? ''
        const resolvedPath =
          rawPath && rawPath.includes('{model}')
            ? replaceModelInPath(rawPath, props.model.model_name || '')
            : rawPath
        const method = (info?.method || 'POST').toUpperCase()
        const fullUrl = resolvedPath ? `${baseUrl}${resolvedPath}` : ''
        return { type, method, path: resolvedPath, fullUrl }
      }),
    [props.endpoints, props.endpointMap, props.model.model_name, baseUrl]
  )

  return (
    <section>
      <SectionTitle
        aside={
          <button
            type='button'
            onClick={() => props.onOpenApiTab()}
            className='text-muted-foreground hover:text-foreground inline-flex items-center gap-0.5 text-xs font-medium transition-colors'
          >
            <span>{t('Code samples')}</span>
            <ChevronRight aria-hidden='true' className='size-3.5' />
          </button>
        }
      >
        {t('Supported endpoints')}
      </SectionTitle>
      <ul className='border-border/75 bg-card divide-border/50 divide-y overflow-hidden rounded-2xl border'>
        {items.map((item) => (
          <li
            key={item.type}
            className='hover:bg-muted/25 flex items-center gap-2 px-3.5 py-2.5 transition-colors'
          >
            <button
              type='button'
              onClick={() => props.onOpenApiTab(item.type)}
              className='group flex min-w-0 flex-1 items-center gap-2.5 text-left outline-none focus-visible:underline'
            >
              {item.path && (
                <span
                  className={cn(
                    'w-11 shrink-0 rounded-md px-1.5 py-0.5 text-center font-mono text-[10.5px] leading-4 font-semibold tracking-wide',
                    getEndpointMethodBadgeClass(item.method)
                  )}
                >
                  {item.method}
                </span>
              )}
              {item.path ? (
                <code
                  title={item.fullUrl || item.path}
                  className='text-foreground/90 group-hover:text-foreground min-w-0 flex-1 truncate font-mono text-xs transition-colors'
                >
                  {item.path}
                </code>
              ) : (
                <span className='text-foreground/90 min-w-0 flex-1 truncate font-mono text-xs font-medium'>
                  {item.type}
                </span>
              )}
              {item.path && (
                <span className='bg-muted/70 text-muted-foreground shrink-0 rounded-md px-2 py-0.5 font-mono text-[11px] leading-4 font-medium'>
                  {item.type}
                </span>
              )}
            </button>
            {item.path && (
              <CopyButton
                value={item.fullUrl || item.path}
                tooltip={t('Copy URL')}
                successTooltip={t('Copied!')}
                aria-label={`${t('Copy URL')} ${item.path}`}
                className='text-muted-foreground/60 hover:bg-muted hover:text-foreground size-7 shrink-0 rounded-lg'
                iconClassName='size-3.5'
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function ModelBackendProviderSection(props: { model: PricingModel }) {
  const { t } = useTranslation()
  const model = props.model
  const tags = parseTags(model.tags)
  const rows: { key: string; label: string; content: React.ReactNode }[] = []

  if (tags.length > 0) {
    rows.push({
      key: 'tags',
      label: t('Tags'),
      content: <CatalogPillList items={tags} />,
    })
  }

  if (model.parameter_count) {
    rows.push({
      key: 'parameters',
      label: t('Parameters'),
      content: (
        <span className='text-foreground font-mono text-xs font-semibold tabular-nums'>
          {model.parameter_count}
        </span>
      ),
    })
  }

  if (rows.length === 0) return null

  return (
    <section>
      <SectionTitle>{t('Model')}</SectionTitle>
      <dl className='bg-muted/25 ring-border/50 divide-border/45 dark:bg-muted/20 divide-y overflow-hidden rounded-2xl px-4 ring-1 ring-inset'>
        {rows.map((row) => (
          <div
            key={row.key}
            className='flex flex-col gap-1.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4'
          >
            <dt className='text-muted-foreground shrink-0 text-xs font-medium'>
              {row.label}
            </dt>
            <dd className='min-w-0'>{row.content}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function ModelBackendDetailsSection(props: {
  model: PricingModel
  endpointMap: Record<string, { path?: string; method?: string }>
  onOpenApiTab: (endpointType?: string) => void
}) {
  const endpoints = normalizeCatalogItems(props.model.supported_endpoint_types)
  return (
    <>
      <ModelBackendQuickStats model={props.model} />
      <ModelBackendSignalsSection model={props.model} />
      {endpoints.length > 0 && (
        <ModelEndpointsSection
          model={props.model}
          endpoints={endpoints}
          endpointMap={props.endpointMap}
          onOpenApiTab={props.onOpenApiTab}
        />
      )}
      <ModelBackendProviderSection model={props.model} />
    </>
  )
}

// ----------------------------------------------------------------------------
// Model header (always visible above the detail sections)
// ----------------------------------------------------------------------------

function ModelHeader(props: { model: PricingModel }) {
  const { t } = useTranslation()
  const model = props.model
  const resolved = resolveModelProvider(model.model_name || '')
  const modelIconKey = model.icon || model.vendor_icon || resolved?.icon
  const modelIcon = modelIconKey ? getLobeIcon(modelIconKey, 26) : null
  const description = model.description || model.vendor_description || null
  const contextBadge = formatCompactContext(model.context_length)

  return (
    <header className='relative flex items-start gap-4 pr-10'>
      <div
        aria-hidden='true'
        className='border-border/75 from-background to-muted/45 dark:from-muted/45 dark:to-muted/20 flex size-12 shrink-0 items-center justify-center rounded-2xl border bg-gradient-to-b shadow-[0_1px_2px_rgba(20,20,19,0.05),inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-none'
      >
        {modelIcon || (
          <span className='text-muted-foreground font-mono text-base font-semibold'>
            {model.model_name?.charAt(0).toUpperCase() || '?'}
          </span>
        )}
      </div>
      <div className='min-w-0 flex-1 pt-0.5'>
        <div className='flex items-center gap-1.5'>
          <h1 className='text-foreground truncate font-sans text-lg font-semibold tracking-[-0.025em] sm:text-xl'>
            {model.model_name}
          </h1>
          <CopyButton
            value={model.model_name || ''}
            className='text-muted-foreground/65 hover:bg-muted/80 hover:text-foreground size-7 shrink-0 rounded-lg'
            iconClassName='size-3.5'
            tooltip={t('Copy model name')}
            successTooltip={t('Copied!')}
            aria-label={t('Copy model name')}
          />
        </div>
        <div className='mt-1 flex flex-wrap items-center gap-1.5 text-xs'>
          {model.vendor_name && (
            <span className='text-muted-foreground font-medium'>
              {model.vendor_name}
            </span>
          )}
          {model.vendor_name && (
            <span aria-hidden='true' className='text-muted-foreground/35'>
              ·
            </span>
          )}
          <ModelBillingModeBadge
            model={model}
            appearance='caption'
            className='text-xs font-medium'
          />
          {contextBadge && (
            <>
              <span aria-hidden='true' className='text-muted-foreground/35'>
                ·
              </span>
              <span className='bg-muted/70 text-muted-foreground rounded-md px-1.5 py-0.5 font-mono text-[11px] leading-none font-medium tabular-nums'>
                {contextBadge}
              </span>
            </>
          )}
        </div>
        {description && (
          <p className='text-muted-foreground mt-2.5 text-[13px] leading-relaxed'>
            {description}
          </p>
        )}
      </div>
    </header>
  )
}

// ----------------------------------------------------------------------------
// Base price card (used in the Overview tab)
// ----------------------------------------------------------------------------

function formatRatioLabel(ratio: number | undefined): string {
  return formatCompactMultiplier(ratio) ?? '1x'
}

function PriceSection(props: {
  model: PricingModel
  effectiveRatio: number
  baseRatio?: number
  activeGroup?: string | null
  ratioBreakdown?: string | null
  priceRate: number
  usdExchangeRate: number
  tokenUnit: TokenUnit
  showRechargePrice: boolean
  displayCurrency?: BillingCurrencyType
}) {
  const { t, i18n } = useTranslation()
  const isTokenBased = isTokenBasedModel(props.model)
  const tokenUnitLabel = props.tokenUnit === 'K' ? '1K' : '1M'
  const baseGroupKey = '_effective'
  const baseGroupRatioMap = { [baseGroupKey]: props.effectiveRatio }
  const isDiscountedFromBase =
    props.baseRatio != null &&
    Number.isFinite(props.baseRatio) &&
    props.effectiveRatio < props.baseRatio
  const savingsPercent = getDiscountSavingsPercent(
    props.effectiveRatio,
    props.baseRatio
  )
  const originalGroupRatioMap = isDiscountedFromBase
    ? { [baseGroupKey]: props.baseRatio as number }
    : null
  const currency = useSystemConfigStore((state) => state.config.currency)
  const billingTime = useBillingTime(props.model.billing_expr)
  const dynamicSummary = useMemo(
    () =>
      getDynamicPricingSummary(props.model, {
        now: billingTime === undefined ? undefined : new Date(billingTime),
        tokenUnit: props.tokenUnit,
        showRechargePrice: props.showRechargePrice,
        priceRate: props.priceRate,
        usdExchangeRate: props.usdExchangeRate,
        displayCurrency: props.displayCurrency,
        groupRatioMultiplier: props.effectiveRatio,
      }),
    // Currency is read indirectly by the price formatter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      props.model,
      props.effectiveRatio,
      props.tokenUnit,
      props.showRechargePrice,
      props.priceRate,
      props.usdExchangeRate,
      props.displayCurrency,
      billingTime,
      currency,
    ]
  )
  const originalDynamicEntryMap = useMemo(() => {
    if (!isDiscountedFromBase || props.baseRatio == null) return null
    const originalSummary = getDynamicPricingSummary(props.model, {
      now: billingTime === undefined ? undefined : new Date(billingTime),
      tokenUnit: props.tokenUnit,
      showRechargePrice: props.showRechargePrice,
      priceRate: props.priceRate,
      usdExchangeRate: props.usdExchangeRate,
      displayCurrency: props.displayCurrency,
      groupRatioMultiplier: props.baseRatio,
    })
    if (!originalSummary) return null
    return new Map(
      originalSummary.entries.map((entry) => [
        entry.key,
        entry.formattedRange ?? entry.formatted,
      ])
    )
    // Currency is read indirectly by the price formatter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    props.model,
    props.baseRatio,
    props.tokenUnit,
    props.showRechargePrice,
    props.priceRate,
    props.usdExchangeRate,
    props.displayCurrency,
    billingTime,
    isDiscountedFromBase,
    currency,
  ])
  const effectivePriceHeader = (
    <div className='mb-3.5 flex flex-wrap items-center justify-between gap-2'>
      <h2 className='text-foreground text-[13px] font-semibold tracking-[-0.01em]'>
        {props.effectiveRatio !== 1 || props.activeGroup
          ? t('Current Price')
          : t('Base Price')}
      </h2>
      {(props.effectiveRatio !== 1 || props.activeGroup) && (
        <div className='flex flex-wrap items-center gap-1.5'>
          <span
            title={props.ratioBreakdown ?? undefined}
            className={cn(
              'inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] leading-4 font-medium tabular-nums',
              isDiscountedFromBase
                ? 'bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                : 'bg-background/85 text-muted-foreground ring-border/55 ring-1 ring-inset'
            )}
          >
            {props.activeGroup && <span>{props.activeGroup}</span>}
            {props.activeGroup && <span aria-hidden='true'>·</span>}
            <span>{formatRatioLabel(props.effectiveRatio)}</span>
            {props.ratioBreakdown && (
              <span className='hidden opacity-75 sm:inline'>
                ({props.ratioBreakdown})
              </span>
            )}
          </span>
          {savingsPercent != null && (
            <span className='rounded-full bg-emerald-500/12 px-2 py-0.5 text-[11px] leading-4 font-semibold text-emerald-700 tabular-nums ring-1 ring-emerald-500/20 ring-inset dark:bg-emerald-500/18 dark:text-emerald-300 dark:ring-emerald-400/25'>
              {t('Save {{percent}}%', { percent: savingsPercent })}
            </span>
          )}
        </div>
      )}
    </div>
  )

  const primaryPriceTypes: { label: string; type: PriceType }[] = [
    { label: t('Input'), type: 'input' },
    { label: t('Output'), type: 'output' },
  ]
  const secondaryPriceTypes: {
    label: string
    type: PriceType
    available: boolean
  }[] = [
    {
      label: t('Cached input'),
      type: 'cache',
      available: props.model.cache_ratio != null,
    },
    {
      label: t('Cache write'),
      type: 'create_cache',
      available: props.model.create_cache_ratio != null,
    },
    {
      label: t('Image input'),
      type: 'image',
      available: props.model.image_ratio != null,
    },
    {
      label: t('Audio input'),
      type: 'audio_input',
      available: props.model.audio_ratio != null,
    },
    {
      label: t('Audio output'),
      type: 'audio_output',
      available:
        props.model.audio_ratio != null &&
        props.model.audio_completion_ratio != null,
    },
  ]

  if (dynamicSummary) {
    if (dynamicSummary.isSpecialExpression) {
      return (
        <section>
          {effectivePriceHeader}
          <div className='rounded-lg border border-amber-200/70 bg-amber-50/70 p-3 dark:border-amber-500/20 dark:bg-amber-500/10'>
            <div className='text-sm font-medium text-amber-800 dark:text-amber-200'>
              {t('Special billing expression')}
            </div>
            <p className='text-muted-foreground mt-1 text-xs'>
              {t(
                pricingDisplayFallbackKey(
                  dynamicSummary.rawExpression,
                  props.model.billing_usage_schema
                )
              )}
            </p>
            <div className='mt-3'>
              <div className='text-muted-foreground mb-1 text-[10px] font-medium tracking-wider uppercase'>
                {t('Raw expression')}
              </div>
              <code className='text-muted-foreground bg-background/80 block max-h-28 overflow-auto rounded-md border px-2 py-1.5 font-mono text-xs break-all'>
                {dynamicSummary.rawExpression}
              </code>
            </div>
          </div>
        </section>
      )
    }

    return (
      <section className='bg-muted/35 ring-border/55 dark:bg-muted/25 rounded-2xl p-4 ring-1 ring-inset sm:p-5'>
        {effectivePriceHeader}
        {dynamicSummary.providerCount && (
          <p className='text-muted-foreground mb-2.5 text-xs'>
            {t('{{count}} providers', { count: dynamicSummary.providerCount })}
            {dynamicSummary.hasUnconfiguredProviders &&
              ` · ${t('Not configured for some providers')}`}
          </p>
        )}
        {dynamicSummary.isMixedBilling && (
          <p className='text-muted-foreground mb-2.5 text-xs'>
            {t('Token or per-call pricing')}
          </p>
        )}
        {dynamicSummary.primaryEntries.length > 0 ? (
          <div
            className={cn(
              'grid',
              dynamicSummary.primaryEntries.length > 1 &&
                'divide-border/50 grid-cols-2 divide-x'
            )}
          >
            {dynamicSummary.primaryEntries.map((entry) => {
              const unitLabelKey = getDynamicPriceUnitLabelKey(entry)
              const unitLabel = taskUsageUnitLabel(
                entry,
                i18n.language,
                unitLabelKey ? t(unitLabelKey) : tokenUnitLabel
              )
              const originalFormatted = originalDynamicEntryMap?.get(entry.key)
              return (
                <div
                  key={entry.key}
                  className={cn(
                    'flex min-w-0 flex-col gap-1',
                    dynamicSummary.primaryEntries.length > 1 &&
                      'px-4 first:pl-0 last:pr-0'
                  )}
                >
                  <div className='text-muted-foreground/85 text-xs font-medium'>
                    <DynamicPriceEntryLabel entry={entry} />
                  </div>
                  <div className='flex flex-wrap items-baseline gap-x-1.5 font-mono text-2xl leading-tight font-semibold tracking-[-0.03em] tabular-nums'>
                    <span
                      className={
                        isDiscountedFromBase
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-foreground'
                      }
                    >
                      {entry.formattedRange ?? entry.formatted}
                    </span>
                    <span className='text-muted-foreground/65 text-xs font-normal'>
                      / {unitLabel}
                    </span>
                  </div>
                  {originalFormatted && (
                    <span className='text-muted-foreground/50 font-mono text-xs leading-none font-normal tabular-nums line-through'>
                      {originalFormatted}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        ) : (
          <p className='text-muted-foreground text-sm'>
            {dynamicSummary.hasUnconfiguredProviders
              ? t('Not configured')
              : t('Dynamic Pricing')}
          </p>
        )}
        {dynamicSummary.secondaryEntries.length > 0 && (
          <div className='border-border/50 divide-border/40 mt-4 divide-y border-t pt-2'>
            {dynamicSummary.secondaryEntries.map((entry) => {
              const unitLabelKey = getDynamicPriceUnitLabelKey(entry)
              const unitLabel = taskUsageUnitLabel(
                entry,
                i18n.language,
                unitLabelKey ? t(unitLabelKey) : tokenUnitLabel
              )
              return (
                <div
                  key={entry.key}
                  className='flex items-baseline justify-between gap-4 py-2 first:pt-1 last:pb-0'
                >
                  <span className='text-muted-foreground text-xs font-medium'>
                    <DynamicPriceEntryLabel entry={entry} />
                  </span>
                  <span className='text-foreground/85 font-mono text-[13px] font-medium tabular-nums'>
                    {entry.formattedRange ?? entry.formatted}
                    <span className='text-muted-foreground/65 ml-1 text-xs font-normal'>
                      / {unitLabel}
                    </span>
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </section>
    )
  }

  if (isUnconfiguredTaskUsageModel(props.model)) {
    return (
      <section className='bg-muted/35 ring-border/55 dark:bg-muted/25 rounded-2xl p-4 ring-1 ring-inset sm:p-5'>
        {effectivePriceHeader}
        <UnconfiguredTaskPricingNotice model={props.model} />
      </section>
    )
  }

  if (!isTokenBased) {
    return (
      <section className='bg-muted/35 ring-border/55 dark:bg-muted/25 rounded-2xl p-4 ring-1 ring-inset sm:p-5'>
        {effectivePriceHeader}
        <div className='flex flex-col gap-1'>
          <span className='text-muted-foreground/85 text-xs font-medium'>
            {t('Per request')}
          </span>
          <span
            className={cn(
              'inline-flex flex-wrap items-baseline gap-x-1.5 font-mono text-2xl leading-tight font-semibold tracking-[-0.03em] tabular-nums',
              isDiscountedFromBase
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-foreground'
            )}
          >
            <span>
              {formatFixedPrice(
                props.model,
                baseGroupKey,
                props.showRechargePrice,
                props.priceRate,
                props.usdExchangeRate,
                baseGroupRatioMap,
                props.displayCurrency
              )}
            </span>
            <span className='text-muted-foreground/65 text-xs font-normal'>
              / {t('request')}
            </span>
          </span>
          {originalGroupRatioMap && (
            <span className='text-muted-foreground/50 font-mono text-xs leading-none font-normal tabular-nums line-through'>
              {formatFixedPrice(
                props.model,
                baseGroupKey,
                props.showRechargePrice,
                props.priceRate,
                props.usdExchangeRate,
                originalGroupRatioMap,
                props.displayCurrency
              )}
            </span>
          )}
        </div>
      </section>
    )
  }

  const secondaryItems = secondaryPriceTypes.filter((p) => p.available)

  return (
    <section className='bg-muted/35 ring-border/55 dark:bg-muted/25 rounded-2xl p-4 ring-1 ring-inset sm:p-5'>
      {effectivePriceHeader}
      <div className='divide-border/50 grid grid-cols-2 divide-x'>
        {primaryPriceTypes.map((item) => (
          <div
            key={item.type}
            className='flex min-w-0 flex-col gap-1 px-4 first:pl-0 last:pr-0'
          >
            <div className='text-muted-foreground/85 text-xs font-medium'>
              {item.label}
            </div>
            <div className='flex flex-wrap items-baseline gap-x-1.5 font-mono text-2xl leading-tight font-semibold tracking-[-0.03em] tabular-nums'>
              <span
                className={
                  isDiscountedFromBase
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-foreground'
                }
              >
                {formatGroupPrice(
                  props.model,
                  baseGroupKey,
                  item.type,
                  props.tokenUnit,
                  props.showRechargePrice,
                  props.priceRate,
                  props.usdExchangeRate,
                  baseGroupRatioMap,
                  props.displayCurrency
                )}
              </span>
              <span className='text-muted-foreground/65 text-xs font-normal'>
                / {tokenUnitLabel}
              </span>
            </div>
            {originalGroupRatioMap && (
              <span className='text-muted-foreground/50 font-mono text-xs leading-none font-normal tabular-nums line-through'>
                {formatGroupPrice(
                  props.model,
                  baseGroupKey,
                  item.type,
                  props.tokenUnit,
                  props.showRechargePrice,
                  props.priceRate,
                  props.usdExchangeRate,
                  originalGroupRatioMap,
                  props.displayCurrency
                )}
              </span>
            )}
          </div>
        ))}
      </div>
      {secondaryItems.length > 0 && (
        <div className='border-border/50 divide-border/40 mt-4 divide-y border-t pt-2'>
          {secondaryItems.map((item) => (
            <div
              key={item.type}
              className='flex items-baseline justify-between gap-4 py-2 first:pt-1 last:pb-0'
            >
              <span className='text-muted-foreground text-xs font-medium'>
                {item.label}
              </span>
              <span className='inline-flex flex-wrap items-baseline gap-x-1.5 font-mono text-[13px] font-medium tabular-nums'>
                <span className='text-foreground/90'>
                  {formatGroupPrice(
                    props.model,
                    baseGroupKey,
                    item.type,
                    props.tokenUnit,
                    props.showRechargePrice,
                    props.priceRate,
                    props.usdExchangeRate,
                    baseGroupRatioMap,
                    props.displayCurrency
                  )}
                </span>
                {originalGroupRatioMap && (
                  <span className='text-muted-foreground/55 text-xs font-normal line-through'>
                    {formatGroupPrice(
                      props.model,
                      baseGroupKey,
                      item.type,
                      props.tokenUnit,
                      props.showRechargePrice,
                      props.priceRate,
                      props.usdExchangeRate,
                      originalGroupRatioMap,
                      props.displayCurrency
                    )}
                  </span>
                )}
                <span className='text-muted-foreground/60 text-xs font-normal'>
                  / {tokenUnitLabel}
                </span>
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

// ----------------------------------------------------------------------------
// Auto group chain (used inside group pricing section)
// ----------------------------------------------------------------------------

function PricingGroupBadge(props: {
  group: string
  groupIcons?: Record<string, string>
  className?: string
}) {
  const iconName = resolveGroupIconName(props.group, props.groupIcons)
  const icon = iconName ? getLobeIcon(iconName, 14) : null

  return (
    <GroupBadge
      group={props.group}
      size='sm'
      showDot={false}
      className={cn(
        'bg-muted/65 text-foreground! h-6 gap-1.5 rounded-md px-2 text-xs! font-medium!',
        props.className
      )}
    >
      {icon ? (
        <>
          <span
            aria-hidden='true'
            className='flex size-3.5 shrink-0 items-center justify-center'
          >
            {icon}
          </span>
          <span className='min-w-0 truncate leading-normal'>{props.group}</span>
        </>
      ) : undefined}
    </GroupBadge>
  )
}

function AutoGroupChain(props: {
  model: PricingModel
  autoGroups: string[]
  groupIcons?: Record<string, string>
}) {
  const { t } = useTranslation()
  const modelEnableGroups = Array.isArray(props.model.enable_groups)
    ? props.model.enable_groups
    : []
  const autoChain = props.autoGroups.filter(
    (g) => modelEnableGroups.includes('all') || modelEnableGroups.includes(g)
  )

  if (autoChain.length === 0) return null

  return (
    <div className='bg-muted/25 ring-border/45 text-muted-foreground mb-3 flex flex-wrap items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs ring-1 ring-inset'>
      <span className='text-muted-foreground/85 text-[11px] font-medium'>
        {t('Auto Group Chain')}
      </span>
      <ChevronRight
        aria-hidden='true'
        className='text-muted-foreground/45 size-3 shrink-0'
      />
      {autoChain.map((g, idx) => (
        <span key={g} className='inline-flex items-center gap-1.5'>
          <PricingGroupBadge
            group={g}
            groupIcons={props.groupIcons}
            className='bg-background/90 text-foreground/85! ring-border/55 dark:bg-muted/60 h-5.5 ring-1 ring-inset'
          />
          {idx < autoChain.length - 1 && (
            <ChevronRight
              aria-hidden='true'
              className='text-muted-foreground/45 size-3 shrink-0'
            />
          )}
        </span>
      ))}
    </div>
  )
}

type DynamicPriceOptions = Parameters<typeof getDynamicPriceEntries>[1]
type DynamicPricingTier = ReturnType<typeof getDynamicPricingTiers>[number]
type DynamicFormattedPricesByTier = Map<DynamicPricingTier, Map<string, string>>

function getDynamicPriceFields(
  tiers: DynamicPricingTier[],
  options: DynamicPriceOptions
) {
  const cachePricingMode = getTierCachePricingMode(
    tiers.filter((tier): tier is ParsedTier => !('unitPrices' in tier)),
    options.modelName
  )
  return [
    ...new Map(
      tiers
        .flatMap((tier) =>
          getDynamicPriceEntries(tier, {
            ...options,
            cachePricingMode,
          })
        )
        .map((entry) => [entry.field, entry])
    ).values(),
  ]
}

function getDynamicFormattedPricesByTier(
  tiers: DynamicPricingTier[],
  options: DynamicPriceOptions
): DynamicFormattedPricesByTier {
  return new Map(
    tiers.map((tier) => [
      tier,
      new Map(
        getDynamicPriceEntries(tier, options).map((entry) => [
          entry.field,
          entry.formatted,
        ])
      ),
    ])
  )
}

// ----------------------------------------------------------------------------
// Group pricing table
// ----------------------------------------------------------------------------

type GroupPricingSectionProps = {
  model: PricingModel
  groupRatio: Record<string, number>
  baseGroupRatio?: Record<string, number>
  groupRatioMode?: Record<string, string>
  userGroup?: string
  userGroupDiscount?: number
  selectedGroup?: string
  usableGroup: Record<string, { desc: string; ratio: number }>
  groupIcons?: Record<string, string>
  groupAccess?: Record<string, GroupAccessEvalResult>
  autoGroups: string[]
  priceRate: number
  usdExchangeRate: number
  tokenUnit: TokenUnit
  showRechargePrice?: boolean
  displayCurrency?: BillingCurrencyType
}

// Plugin keys cannot start with an underscore, so this tab value is free.
const ORDINARY_PRICING_TAB = '__model__'

function GroupPricingSection(props: GroupPricingSectionProps) {
  const { t } = useTranslation()
  if (props.model.price_unavailable) return null
  const variants = props.model.billing_plugin_variants
  if (!variants?.length) {
    return <ProviderGroupPricingSection {...props} />
  }
  const ordinary = props.model.ordinary_pricing
  return (
    <section>
      <SectionTitle>{t('Pricing by Group')}</SectionTitle>
      <Tabs
        key={props.model.model_name}
        defaultValue={ordinary ? ORDINARY_PRICING_TAB : variants[0].plugin_key}
      >
        <TabsList
          aria-label={t('Provider')}
          className='max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto'
        >
          {ordinary && (
            <TabsTrigger value={ORDINARY_PRICING_TAB}>
              {t('Default price')}
            </TabsTrigger>
          )}
          {variants.map((variant) => (
            <TabsTrigger
              key={variant.plugin_key}
              value={variant.plugin_key}
              className='max-w-full min-w-0'
            >
              <PluginIcon
                plugin={{
                  key: variant.plugin_key,
                  name: variant.plugin_name,
                  icon: variant.icon,
                }}
                size={16}
              />
              <span className='truncate' title={variant.plugin_name}>
                {variant.plugin_name}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>
        {ordinary && (
          <TabsContent value={ORDINARY_PRICING_TAB}>
            <ProviderGroupPricingSection
              {...props}
              model={withOrdinaryPricing(props.model)}
              hideTitle
            />
          </TabsContent>
        )}
        {variants.map((variant) => (
          <TabsContent key={variant.plugin_key} value={variant.plugin_key}>
            {variant.billing_expr || variant.billing_mode === 'ratio' ? (
              <ProviderGroupPricingSection
                {...props}
                model={withPluginPricing(props.model, variant)}
                hideTitle
              />
            ) : (
              <UnconfiguredTaskPricingNotice
                model={withPluginPricing(props.model, variant)}
              />
            )}
          </TabsContent>
        ))}
      </Tabs>
    </section>
  )
}

function ProviderGroupPricingSection(
  props: GroupPricingSectionProps & { hideTitle?: boolean }
) {
  const { t, i18n } = useTranslation()
  const signedIn = useAuthStore((state) => state.auth.user?.id != null)
  useSystemConfigStore((state) => state.config.currency)
  const showRechargePrice = props.showRechargePrice ?? false

  const availableGroups = useMemo(
    () => getAvailableGroups(props.model, props.usableGroup || {}),
    [props.model, props.usableGroup]
  )

  const isTokenBased = isTokenBasedModel(props.model)
  const tokenUnitLabel = props.tokenUnit === 'K' ? '1K' : '1M'

  const extraPriceTypes = useMemo(() => {
    const types: { label: string; type: PriceType }[] = []
    if (props.model.cache_ratio != null) {
      types.push({ label: t('Cache'), type: 'cache' })
    }
    if (props.model.create_cache_ratio != null) {
      types.push({ label: t('Cache Write'), type: 'create_cache' })
    }
    if (props.model.image_ratio != null) {
      types.push({ label: t('Image'), type: 'image' })
    }
    if (props.model.audio_ratio != null) {
      types.push({ label: t('Audio In'), type: 'audio_input' })
    }
    if (
      props.model.audio_ratio != null &&
      props.model.audio_completion_ratio != null
    ) {
      types.push({ label: t('Audio Out'), type: 'audio_output' })
    }
    return types
  }, [props.model, t])

  if (availableGroups.length === 0) {
    return (
      <section>
        {!props.hideTitle && (
          <SectionTitle>{t('Pricing by Group')}</SectionTitle>
        )}
        <AutoGroupChain
          model={props.model}
          autoGroups={props.autoGroups}
          groupIcons={props.groupIcons}
        />
        <p className='text-muted-foreground text-sm'>
          {t(
            'This model is not available in any group, or no group pricing information is configured.'
          )}
        </p>
      </section>
    )
  }

  const thClass = cn(
    'text-muted-foreground! h-9 px-3.5 py-2 text-[11.5px]! font-medium! whitespace-normal break-words',
    !props.model.billing_usage_schema && 'tracking-[0.01em]'
  )

  if (isDynamicPricingModel(props.model)) {
    const dynamicTiers = props.model.billing_usage_schema
      ? getTaskPricingDisplayTiers(
          props.model.billing_expr,
          props.model.billing_usage_schema
        )
      : getDynamicPricingTiers(props.model)
    const hasRequestPrice = dynamicTiers.some(
      (tier) => !('unitPrices' in tier) && tier.billingUnit === 'request'
    )

    if (dynamicTiers.length === 0) {
      return (
        <section>
          {!props.hideTitle && (
            <SectionTitle>{t('Pricing by Group')}</SectionTitle>
          )}
          <AutoGroupChain
            model={props.model}
            autoGroups={props.autoGroups}
            groupIcons={props.groupIcons}
          />
          <div className='rounded-lg border border-amber-200/70 bg-amber-50/70 p-3 dark:border-amber-500/20 dark:bg-amber-500/10'>
            <div className='text-sm font-medium text-amber-800 dark:text-amber-200'>
              {t('Special billing expression')}
            </div>
            <p className='text-muted-foreground mt-1 text-xs'>
              {t(
                pricingDisplayFallbackKey(
                  props.model.billing_expr || '',
                  props.model.billing_usage_schema
                )
              )}
            </p>
            <div className='mt-3'>
              <div className='text-muted-foreground mb-1 text-[10px] font-medium tracking-wider uppercase'>
                {t('Raw expression')}
              </div>
              <code className='text-muted-foreground bg-background/80 block max-h-28 overflow-auto rounded-md border px-2 py-1.5 font-mono text-xs break-all'>
                {props.model.billing_expr}
              </code>
            </div>
          </div>
        </section>
      )
    }

    const usageExampleRows = evaluateTaskUsageExamples(
      props.model.billing_expr,
      props.model.billing_usage_schema,
      props.model.billing_usage_examples
    )
    const priceFields = getDynamicPriceFields(dynamicTiers, {
      modelName: props.model.model_name,
      tokenUnit: props.tokenUnit,
      showRechargePrice,
      priceRate: props.priceRate,
      usdExchangeRate: props.usdExchangeRate,
      displayCurrency: props.displayCurrency,
      groupRatioMultiplier: 1,
      usageSchema: props.model.billing_usage_schema,
    })
    const formattedPricesByGroup = new Map(
      availableGroups.map((group) => {
        const ratio = getConfiguredGroupRatio(props.groupRatio, group)
        return [
          group,
          getDynamicFormattedPricesByTier(dynamicTiers, {
            modelName: props.model.model_name,
            tokenUnit: props.tokenUnit,
            showRechargePrice,
            priceRate: props.priceRate,
            usdExchangeRate: props.usdExchangeRate,
            displayCurrency: props.displayCurrency,
            groupRatioMultiplier: ratio,
            usageSchema: props.model.billing_usage_schema,
          }),
        ] as const
      })
    )

    return (
      <section>
        {!props.hideTitle && (
          <SectionTitle>{t('Pricing by Group')}</SectionTitle>
        )}
        <AutoGroupChain
          model={props.model}
          autoGroups={props.autoGroups}
          groupIcons={props.groupIcons}
        />
        <div className='space-y-3'>
          {availableGroups.map((group) => {
            const ratio = getConfiguredGroupRatio(props.groupRatio, group)
            const breakdown = formatRatioBreakdown({
              group,
              baseRatio: props.baseGroupRatio?.[group],
              mode: props.groupRatioMode?.[group],
              userGroup: props.userGroup,
              userGroupDiscount: props.userGroupDiscount,
              specialOverrideLabel: t('Special override'),
            })
            const formattedPricesByTier =
              formattedPricesByGroup.get(group) ??
              new Map<DynamicPricingTier, Map<string, string>>()

            const accessStatus = props.groupAccess?.[group]
            const isLocked = Boolean(accessStatus && !accessStatus.allowed)
            const lockReason = isLocked
              ? formatGroupAccessUnmetReason(
                  accessStatus,
                  toIntlLocale(i18n.resolvedLanguage || i18n.language),
                  t,
                  signedIn
                )
              : null

            return (
              <div
                key={group}
                className='border-border/75 bg-card overflow-hidden rounded-2xl border'
              >
                <div className='bg-muted/30 border-border/55 flex items-center justify-between gap-3 border-b px-3.5 py-2.5'>
                  <div className='flex min-w-0 flex-wrap items-center gap-2'>
                    <PricingGroupBadge
                      group={group}
                      groupIcons={props.groupIcons}
                      className='bg-background/90 ring-border/55 dark:bg-muted/60 ring-1 ring-inset'
                    />
                    {isLocked && (
                      <span
                        title={lockReason ?? undefined}
                        className='border-warning/40 bg-warning/10 text-warning inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium'
                      >
                        <Lock className='size-3 shrink-0' aria-hidden='true' />
                        <span>{t('Locked')}</span>
                        {lockReason && (
                          <span className='font-normal opacity-90'>
                            · {lockReason}
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                  <span className='text-muted-foreground font-mono text-xs tabular-nums'>
                    {formatRatioLabel(ratio)}
                    {breakdown && (
                      <span className='text-muted-foreground/75 ml-1.5 font-sans text-[11px]'>
                        ({breakdown})
                      </span>
                    )}
                  </span>
                </div>
                <StaticDataTable
                  className='rounded-none border-0'
                  tableClassName='text-sm [&_tbody>tr]:h-auto'
                  headerRowClassName='bg-muted/30 hover:bg-muted/30'
                  data={dynamicTiers}
                  getRowKey={(tier, tierIndex) =>
                    `${group}-${tier.label}-${tierIndex}`
                  }
                  columns={[
                    ...(hasSimpleTaskPricing(props.model)
                      ? []
                      : [
                          {
                            id: 'tier',
                            header: props.model.billing_usage_schema
                              ? t('Applicable conditions')
                              : t('Tier'),
                            className: thClass,
                            cellClassName:
                              'text-muted-foreground px-3 py-2.5 text-xs! font-normal! whitespace-normal break-words',
                            cell: (tier: DynamicPricingTier) => {
                              if ('unitPrices' in tier) {
                                return (
                                  taskTierConditions(
                                    tier as ParsedTaskTier,
                                    props.model.billing_usage_schema,
                                    i18n.language,
                                    t
                                  ) ||
                                  t(
                                    dynamicTiers.length > 1
                                      ? 'Other cases'
                                      : 'All requests'
                                  )
                                )
                              }
                              if (tier.conditionText) {
                                return `${tier.label}: ${formatBillingCondition(tier.conditionText, t, i18n.language) ?? tier.conditionText}`
                              }
                              return tier.label || t('Default')
                            },
                          },
                        ]),
                    ...priceFields.map((fieldEntry) => {
                      const unitLabelKey =
                        getDynamicPriceUnitLabelKey(fieldEntry)
                      let unitLabel = taskUsageUnitLabel(
                        fieldEntry,
                        i18n.language,
                        unitLabelKey ? t(unitLabelKey) : ''
                      )
                      if (!unitLabel && hasRequestPrice) {
                        unitLabel = t('{{unit}} tokens', {
                          unit: tokenUnitLabel,
                        })
                      }
                      const fieldLabel =
                        fieldEntry.labelKind === 'schema' ? (
                          <DynamicPriceEntryLabel entry={fieldEntry} />
                        ) : (
                          t(fieldEntry.shortLabel)
                        )
                      return {
                        id: fieldEntry.field,
                        header: unitLabel ? (
                          <>
                            {fieldLabel}
                            {` / ${unitLabel}`}
                          </>
                        ) : (
                          fieldLabel
                        ),
                        className: `${thClass} text-right`,
                        cellClassName:
                          'px-3 py-2.5 text-right font-mono! text-[13px]! font-semibold!',
                        cell: (tier: (typeof dynamicTiers)[number]) =>
                          formattedPricesByTier
                            .get(tier)
                            ?.get(fieldEntry.field) ?? '-',
                      }
                    }),
                  ]}
                />
                {usageExampleRows.length > 0 ? (
                  <div className='border-t'>
                    <div className='text-muted-foreground px-3 pt-2 text-[10px] font-medium tracking-wider uppercase'>
                      {t('Price examples')}
                    </div>
                    <StaticDataTable
                      className='rounded-none border-0'
                      tableClassName='text-sm'
                      headerRowClassName='hover:bg-transparent'
                      data={usageExampleRows}
                      getRowKey={(row) => `${group}-${row.label}`}
                      columns={[
                        {
                          id: 'spec',
                          header: t('Spec'),
                          className: thClass,
                          cellClassName: 'text-muted-foreground py-2.5',
                          cell: (row) => row.label,
                        },
                        {
                          id: 'price',
                          header: t('Example price'),
                          className: `${thClass} text-right`,
                          cellClassName: 'py-2.5 text-right font-mono',
                          cell: (row) =>
                            `≈ ${formatTaskUsageUnitPrice(row.total, {
                              tokenUnit: props.tokenUnit,
                              showRechargePrice,
                              priceRate: props.priceRate,
                              usdExchangeRate: props.usdExchangeRate,
                              displayCurrency: props.displayCurrency,
                              groupRatioMultiplier: ratio,
                            })}`,
                        },
                      ]}
                    />
                    <p className='text-muted-foreground/40 px-3 pb-2 text-[10px]'>
                      {t('Approximate prices for common specs.')}
                    </p>
                  </div>
                ) : null}
              </div>
            )
          })}
          <p className='text-muted-foreground/40 mt-1.5 text-[10px]'>
            {dynamicTiers.some(
              (tier) => 'unitPrices' in tier || tier.billingUnit === 'request'
            )
              ? t('Prices shown per usage unit')
              : t('Prices shown per {{unit}} tokens', { unit: tokenUnitLabel })}
          </p>
        </div>
      </section>
    )
  }

  if (isUnconfiguredTaskUsageModel(props.model)) {
    return (
      <section>
        {!props.hideTitle && (
          <SectionTitle>{t('Pricing by Group')}</SectionTitle>
        )}
        <AutoGroupChain
          model={props.model}
          autoGroups={props.autoGroups}
          groupIcons={props.groupIcons}
        />
        <UnconfiguredTaskPricingNotice model={props.model} />
      </section>
    )
  }

  const renderGroupPrice = (group: string, type: PriceType) =>
    formatGroupPrice(
      props.model,
      group,
      type,
      props.tokenUnit,
      showRechargePrice,
      props.priceRate,
      props.usdExchangeRate,
      props.groupRatio,
      props.displayCurrency
    )
  const renderFixedGroupPrice = (group: string) =>
    formatFixedPrice(
      props.model,
      group,
      showRechargePrice,
      props.priceRate,
      props.usdExchangeRate,
      props.groupRatio,
      props.displayCurrency
    )

  return (
    <section>
      {!props.hideTitle && (
        <SectionTitle
          aside={
            isTokenBased
              ? t('Prices shown per {{unit}} tokens', { unit: tokenUnitLabel })
              : undefined
          }
        >
          {t('Pricing by Group')}
        </SectionTitle>
      )}
      <AutoGroupChain
        model={props.model}
        autoGroups={props.autoGroups}
        groupIcons={props.groupIcons}
      />
      <StaticDataTable
        className='border-border/75 bg-card overflow-hidden rounded-2xl border'
        tableClassName='text-sm [&_tbody>tr]:h-auto'
        headerRowClassName='bg-muted/35 hover:bg-muted/35 border-border/60'
        getRowClassName={(group) =>
          props.selectedGroup &&
          props.selectedGroup !== FILTER_ALL &&
          props.selectedGroup === group
            ? 'bg-chart-1/[0.05] hover:bg-chart-1/[0.08]'
            : 'hover:bg-muted/25'
        }
        data={availableGroups}
        getRowKey={(group) => group}
        columns={[
          {
            id: 'group',
            header: t('Group'),
            className: thClass,
            cellClassName: 'px-3.5 py-3',
            cell: (group) => {
              const accessStatus = props.groupAccess?.[group]
              const isLocked = Boolean(accessStatus && !accessStatus.allowed)
              const lockReason = isLocked
                ? formatGroupAccessUnmetReason(
                    accessStatus,
                    toIntlLocale(i18n.resolvedLanguage || i18n.language),
                    t,
                    signedIn
                  )
                : null
              return (
                <div className='flex flex-wrap items-center gap-1.5'>
                  <PricingGroupBadge
                    group={group}
                    groupIcons={props.groupIcons}
                  />
                  {isLocked && (
                    <span
                      title={lockReason ?? undefined}
                      className='border-warning/40 bg-warning/10 text-warning inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px]! font-medium!'
                    >
                      <Lock className='size-2.5 shrink-0' aria-hidden='true' />
                      <span>{t('Locked')}</span>
                    </span>
                  )}
                </div>
              )
            },
          },
          {
            id: 'ratio',
            header: t('Ratio'),
            className: thClass,
            cellClassName:
              'text-muted-foreground px-3.5 py-3 font-mono! text-[12.5px]! font-medium! tabular-nums',
            cell: (group) => {
              const ratio = getConfiguredGroupRatio(props.groupRatio, group)
              const breakdown = formatRatioBreakdown({
                group,
                baseRatio: props.baseGroupRatio?.[group],
                mode: props.groupRatioMode?.[group],
                userGroup: props.userGroup,
                userGroupDiscount: props.userGroupDiscount,
                specialOverrideLabel: t('Special override'),
              })
              return (
                <span title={breakdown ?? undefined}>
                  {formatRatioLabel(ratio)}
                </span>
              )
            },
          },
          ...(isTokenBased
            ? [
                {
                  id: 'input',
                  header: t('Input'),
                  className: `${thClass} text-right`,
                  cellClassName:
                    'px-3.5 py-3 text-right font-mono! text-[13.5px]! font-semibold! tabular-nums',
                  cell: (group: string) => renderGroupPrice(group, 'input'),
                },
                {
                  id: 'output',
                  header: t('Output'),
                  className: `${thClass} text-right`,
                  cellClassName:
                    'px-3.5 py-3 text-right font-mono! text-[13.5px]! font-semibold! tabular-nums',
                  cell: (group: string) => renderGroupPrice(group, 'output'),
                },
                ...extraPriceTypes.map((ep) => ({
                  id: ep.type,
                  header: ep.label,
                  className: `${thClass} text-right`,
                  cellClassName:
                    'text-foreground/80 px-3.5 py-3 text-right font-mono! text-[12.5px]! font-medium! tabular-nums',
                  cell: (group: string) => renderGroupPrice(group, ep.type),
                })),
              ]
            : [
                {
                  id: 'price',
                  header: t('Price'),
                  className: `${thClass} text-right`,
                  cellClassName:
                    'px-3.5 py-3 text-right font-mono! text-[13.5px]! font-semibold! tabular-nums',
                  cell: renderFixedGroupPrice,
                },
              ]),
        ]}
      />
      {props.hideTitle && isTokenBased && (
        <p className='text-muted-foreground/65 mt-2 text-[11px]'>
          {t('Prices shown per {{unit}} tokens', { unit: tokenUnitLabel })}
        </p>
      )}
    </section>
  )
}

const TAB_VALUES = ['overview', 'performance', 'api'] as const
type TabValue = (typeof TAB_VALUES)[number]

const TAB_META: Record<
  TabValue,
  { icon: React.ComponentType<{ className?: string }>; labelKey: string }
> = {
  overview: { icon: Info, labelKey: 'Overview' },
  performance: { icon: HeartPulse, labelKey: 'Performance' },
  api: { icon: Code2, labelKey: 'API' },
}

export interface ModelDetailsContentProps {
  model: PricingModel
  groupRatio: Record<string, number>
  baseGroupRatio?: Record<string, number>
  groupRatioMode?: Record<string, string>
  userGroup?: string
  userGroupDiscount?: number
  selectedGroup?: string
  usableGroup: Record<string, { desc: string; ratio: number }>
  groupIcons?: Record<string, string>
  groupAccess?: Record<string, GroupAccessEvalResult>
  endpointMap: Record<string, { path?: string; method?: string }>
  autoGroups: string[]
  priceRate: number
  usdExchangeRate: number
  tokenUnit: TokenUnit
  showRechargePrice?: boolean
  displayCurrency?: BillingCurrencyType
}

export function ModelDetailsContent(props: ModelDetailsContentProps) {
  const { t } = useTranslation()
  const [activeTab, setActiveTab] = useState<TabValue>('overview')
  const [selectedApiEndpoint, setSelectedApiEndpoint] = useState<
    string | undefined
  >(undefined)
  const showRechargePrice = props.showRechargePrice ?? false
  const hasEffectiveContext = Boolean(
    props.model.group_ratio ||
    (props.selectedGroup && props.selectedGroup !== FILTER_ALL) ||
    (props.userGroupDiscount != null && props.userGroupDiscount !== 1)
  )
  // The group pricing tabs list a model-level base price beside the plugin
  // prices.
  const baseModel = useMemo(
    () =>
      withBasePricing(
        hasEffectiveContext
          ? {
              ...props.model,
              group_ratio: props.model.group_ratio ?? props.groupRatio,
              user_group_discount:
                props.model.user_group_discount ?? props.userGroupDiscount,
            }
          : props.model
      ),
    [
      props.model,
      props.groupRatio,
      props.userGroupDiscount,
      hasEffectiveContext,
    ]
  )
  const displaySelection = useMemo(
    () =>
      hasEffectiveContext
        ? getDisplayGroupSelection(baseModel, props.selectedGroup)
        : { group: null, ratio: 1 },
    [baseModel, props.selectedGroup, hasEffectiveContext]
  )
  let activeBaseRatio: number | undefined
  if (displaySelection.group) {
    activeBaseRatio = props.baseGroupRatio?.[displaySelection.group]
  } else if (displaySelection.ratio < 1) {
    activeBaseRatio = 1
  }
  const activePriceGroup =
    displaySelection.group ??
    (displaySelection.ratio !== 1 ? props.userGroup || null : null)
  const displayBreakdown = displaySelection.group
    ? formatRatioBreakdown({
        group: displaySelection.group,
        baseRatio: activeBaseRatio,
        mode: props.groupRatioMode?.[displaySelection.group],
        userGroup: props.userGroup,
        userGroupDiscount: props.userGroupDiscount,
        specialOverrideLabel: t('Special override'),
      })
    : null

  const isDynamic =
    baseModel.billing_mode === 'tiered_expr' && Boolean(baseModel.billing_expr)

  const simpleTaskPricing = hasSimpleTaskPricing(baseModel)
  const taskTiers = getTaskPricingDisplayTiers(
    baseModel.billing_expr,
    baseModel.billing_usage_schema
  )
  const showBasePrices =
    !baseModel.billing_usage_schema ||
    simpleTaskPricing ||
    taskTiers.length === 0

  const handleOpenApiTab = (endpointType?: string) => {
    if (endpointType) {
      setSelectedApiEndpoint(endpointType)
    }
    setActiveTab('api')
  }

  return (
    <div className='@container/details space-y-5'>
      <ModelHeader model={props.model} />

      <Tabs
        value={activeTab}
        onValueChange={(value) => setActiveTab(value as TabValue)}
        className='gap-5'
      >
        <TabsList className='border-border/55 bg-muted/45 h-9 w-fit gap-0.5 rounded-xl border p-1 group-data-horizontal/tabs:h-auto'>
          {TAB_VALUES.map((value) => {
            const Icon = TAB_META[value].icon
            return (
              <TabsTrigger
                key={value}
                value={value}
                className='data-active:ring-border/70 h-7 flex-none gap-1.5 rounded-lg px-3 text-xs font-medium data-active:shadow-2xs data-active:ring-1'
              >
                <Icon className='size-3.5 opacity-80' />
                <span className='truncate'>{t(TAB_META[value].labelKey)}</span>
              </TabsTrigger>
            )
          })}
        </TabsList>

        <TabsContent value='overview' className='space-y-6 outline-none'>
          <OverviewSummaryGrid model={props.model} />

          {showBasePrices && (
            <PriceSection
              model={baseModel}
              effectiveRatio={displaySelection.ratio}
              baseRatio={activeBaseRatio}
              activeGroup={activePriceGroup}
              ratioBreakdown={displayBreakdown}
              priceRate={props.priceRate}
              usdExchangeRate={props.usdExchangeRate}
              tokenUnit={props.tokenUnit}
              showRechargePrice={showRechargePrice}
              displayCurrency={props.displayCurrency}
            />
          )}

          {isDynamic && !simpleTaskPricing && (
            <DynamicPricingBreakdown
              modelName={baseModel.model_name}
              billingExpr={baseModel.billing_expr}
              usageSchema={baseModel.billing_usage_schema}
              taskPriceOptions={{
                tokenUnit: props.tokenUnit,
                showRechargePrice,
                priceRate: props.priceRate,
                usdExchangeRate: props.usdExchangeRate,
                displayCurrency: props.displayCurrency,
                groupRatioMultiplier: displaySelection.ratio,
              }}
            />
          )}

          <GroupPricingSection
            model={props.model}
            groupRatio={props.groupRatio}
            baseGroupRatio={props.baseGroupRatio}
            groupRatioMode={props.groupRatioMode}
            userGroup={props.userGroup}
            userGroupDiscount={props.userGroupDiscount}
            selectedGroup={props.selectedGroup}
            usableGroup={props.usableGroup}
            groupIcons={props.groupIcons}
            groupAccess={props.groupAccess}
            autoGroups={props.autoGroups}
            priceRate={props.priceRate}
            usdExchangeRate={props.usdExchangeRate}
            tokenUnit={props.tokenUnit}
            showRechargePrice={showRechargePrice}
            displayCurrency={props.displayCurrency}
          />

          <ModelBackendDetailsSection
            model={props.model}
            endpointMap={props.endpointMap}
            onOpenApiTab={handleOpenApiTab}
          />
        </TabsContent>

        <TabsContent value='performance' className='outline-none'>
          <ModelDetailsPerformance
            model={props.model}
            groupIcons={props.groupIcons}
          />
        </TabsContent>

        <TabsContent value='api' className='outline-none'>
          <ModelDetailsApi
            model={props.model}
            endpointMap={props.endpointMap}
            selectedEndpointType={selectedApiEndpoint}
            onSelectEndpointType={setSelectedApiEndpoint}
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}

// ----------------------------------------------------------------------------
// Drawer & page wrappers
// ----------------------------------------------------------------------------

export interface ModelDetailsDrawerProps extends ModelDetailsContentProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function ModelDetailsDrawer(props: ModelDetailsDrawerProps) {
  const { t } = useTranslation()
  const { open, onOpenChange, ...contentProps } = props

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side='right'
        className={sideDrawerContentClassName(
          'border-border/80 shadow-[-12px_0_40px_-14px_rgba(20,20,19,0.12)] sm:max-w-xl lg:max-w-[720px] dark:shadow-[-16px_0_48px_-14px_rgba(0,0,0,0.65)]'
        )}
      >
        <SheetHeader className='sr-only'>
          <SheetTitle>{props.model.model_name}</SheetTitle>
          <SheetDescription>{t('Model details')}</SheetDescription>
        </SheetHeader>
        <div
          aria-hidden='true'
          className='from-chart-1/[0.045] pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b to-transparent'
        />
        <div className='relative flex-1 overflow-y-auto px-5 pt-5 pb-7 sm:px-7 sm:pt-6 sm:pb-8'>
          <ModelDetailsContent key={props.model.model_name} {...contentProps} />
        </div>
      </SheetContent>
    </Sheet>
  )
}

export function ModelDetails() {
  const { t } = useTranslation()
  const signedIn = useAuthStore((s) => !!s.auth.user)
  const { modelId } = useParams({ from: '/pricing/$modelId/' })
  const search = useSearch({ from: '/pricing/$modelId/' })
  const navigate = useNavigate()

  const {
    models,
    groupRatio,
    baseGroupRatio,
    groupRatioMode,
    userGroup,
    userGroupDiscount,
    usableGroup,
    groupAccess,
    endpointMap,
    autoGroups,
    isLoading,
    priceRate,
    usdExchangeRate,
  } = usePricingData()

  const tokenUnit: TokenUnit =
    search.tokenUnit === 'K' ? 'K' : DEFAULT_TOKEN_UNIT

  const model = useMemo(() => {
    if (!models || !modelId) return null
    return models.find((m) => m.model_name === modelId) || null
  }, [models, modelId])

  const handleBack = () => {
    navigate({ to: '/pricing', search })
  }

  const wrapPage = (title: string, body: React.ReactNode) => {
    if (signedIn) {
      return (
        <AuthenticatedLayout>
          <SectionPageLayout>
            <SectionPageLayout.Title>{title}</SectionPageLayout.Title>
            <SectionPageLayout.Actions>
              <Button
                variant='outline'
                size='sm'
                onClick={handleBack}
                className='h-8 gap-1.5 rounded-lg text-xs'
              >
                <ArrowLeft className='size-3.5' />
                {t('Back')}
              </Button>
            </SectionPageLayout.Actions>
            <SectionPageLayout.Content>
              <div className='mx-auto max-w-5xl pb-8'>{body}</div>
            </SectionPageLayout.Content>
          </SectionPageLayout>
        </AuthenticatedLayout>
      )
    }

    return (
      <PublicLayout>
        <div className='mx-auto max-w-5xl px-4 sm:px-6'>
          <Button
            variant='ghost'
            size='sm'
            onClick={handleBack}
            className='text-muted-foreground hover:text-foreground mb-4 h-auto gap-1 px-0 py-1 text-xs'
          >
            <ArrowLeft className='size-3.5' />
            {t('Back')}
          </Button>
          {body}
        </div>
      </PublicLayout>
    )
  }

  if (isLoading) {
    return wrapPage(
      t('Model Square'),
      <div>
        <div className='space-y-2'>
          <Skeleton className='h-7 w-64' />
          <Skeleton className='h-4 w-40' />
          <Skeleton className='h-4 w-full max-w-md' />
        </div>
        <div className='mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4'>
          {MODEL_DETAILS_SKELETON_KEYS.map((key) => (
            <Skeleton key={`metric-${key}`} className='h-16 w-full' />
          ))}
        </div>
        <div className='mt-6 space-y-3'>
          {MODEL_DETAILS_SKELETON_KEYS.map((key) => (
            <Skeleton key={`section-${key}`} className='h-24 w-full' />
          ))}
        </div>
      </div>
    )
  }

  if (!model) {
    return wrapPage(
      t('Model Square'),
      <div className='mx-auto max-w-2xl py-12 text-center'>
        <h2 className='mb-1 text-base font-semibold'>{t('Model not found')}</h2>
        <p className='text-muted-foreground mb-4 text-sm'>
          {t("The model you're looking for doesn't exist.")}
        </p>
        <Button onClick={handleBack} variant='outline' size='sm'>
          {t('Back to Models')}
        </Button>
      </div>
    )
  }

  return wrapPage(
    model.model_name,
    <ModelDetailsContent
      model={model}
      groupRatio={groupRatio || {}}
      baseGroupRatio={baseGroupRatio}
      groupRatioMode={groupRatioMode}
      userGroup={userGroup}
      userGroupDiscount={userGroupDiscount}
      selectedGroup={search.group}
      usableGroup={usableGroup || {}}
      groupAccess={groupAccess}
      autoGroups={autoGroups || []}
      priceRate={priceRate ?? 1}
      usdExchangeRate={usdExchangeRate ?? 1}
      tokenUnit={tokenUnit}
      displayCurrency={search.currency}
      endpointMap={
        (endpointMap as Record<string, { path?: string; method?: string }>) ||
        {}
      }
    />
  )
}
