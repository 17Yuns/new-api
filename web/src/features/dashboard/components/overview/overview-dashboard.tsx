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
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CreditCard,
  FileText,
  Info,
  KeyRound,
  RadioTower,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
  Timer,
  X,
  type LucideIcon,
} from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import {
  CardStaggerContainer,
  CardStaggerItem,
} from '@/components/page-transition'
import { Button } from '@/components/ui/button'
import { getPreviewText } from '@/features/dashboard/lib'
import type { AnnouncementItem } from '@/features/dashboard/types'
import { fetchTokenKey, getApiKeys } from '@/features/keys/api'
import type { ApiKey } from '@/features/keys/types'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { useStatus } from '@/hooks/use-status'
import { getUserModels } from '@/lib/api'
import { handleServerError } from '@/lib/handle-server-error'
import { MOTION_TRANSITION } from '@/lib/motion'
import { ROLE } from '@/lib/roles'
import { requireServerSuccess } from '@/lib/server-error-message'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

import {
  useAnnouncements,
  useApiInfo,
  useDashboardContentVisibility,
} from '../../hooks/use-status-data'
import { AnnouncementDetailModal } from './announcement-detail-dialog'
import { AnnouncementsPanel } from './announcements-panel'
import { ApiInfoPanel } from './api-info-panel'
import { FAQPanel } from './faq-panel'
import { PerformanceHealthPanel } from './performance-health-panel'
import { SummaryCards } from './summary-cards'
import { UptimePanel } from './uptime-panel'

const SETUP_GUIDE_VISIBILITY_STORAGE_KEY =
  'dashboard_overview_setup_guide_expanded'
const DEFAULT_DOCS_URL = 'https://docs.newapi.pro'

type DashboardActionPath =
  | '/keys'
  | '/wallet'
  | '/playground'
  | '/channels'
  | '/usage-logs'
  | '/pricing'

interface StartStep {
  title: string
  description: string
  to: DashboardActionPath
  icon: LucideIcon
  completed: boolean
}

interface QuickAction {
  title: string
  description: string
  to: DashboardActionPath
  icon: LucideIcon
  badge?: string
  adminOnly?: boolean
}

interface RequestExample {
  endpoint: string
  model: string
  keyName: string
  keyId?: number
  displayKey: string
  ready: boolean
}

interface HeroSignal {
  label: string
  value: string
  icon: LucideIcon
  active?: boolean
}

interface FeaturedModelCard {
  id: string
  name: string
  badgeKey?: string
  tagKeys: readonly string[]
  bannerClass: string
  artwork: ReactNode
}

const FEATURED_MODEL_CARDS: readonly FeaturedModelCard[] = [
  {
    id: 'claude',
    name: 'Claude',
    badgeKey: 'Featured',
    tagKeys: ['Deep reasoning', 'Complex tasks', 'Writing'],
    bannerClass:
      'bg-[#6ea6e5] text-[#171717] dark:bg-[#314e73] dark:text-[#eef4fb]',
    artwork: (
      <svg
        viewBox='0 0 120 84'
        className='h-16 w-24'
        fill='none'
        aria-hidden='true'
      >
        <path
          d='M60 16C48 16 40 25 40 36C40 44 45 50 49 55H71C75 50 80 44 80 36C80 25 72 16 60 16Z'
          stroke='currentColor'
          strokeWidth='1.7'
          strokeLinecap='round'
          strokeLinejoin='round'
        />
        <path
          d='M51 61H69M54 66H66'
          stroke='currentColor'
          strokeWidth='1.7'
          strokeLinecap='round'
        />
        <circle
          cx='50'
          cy='31'
          r='3'
          fill='#ffffff'
          stroke='currentColor'
          strokeWidth='1.4'
        />
        <circle
          cx='68'
          cy='28'
          r='3.5'
          fill='#ffffff'
          stroke='currentColor'
          strokeWidth='1.4'
        />
        <circle
          cx='62'
          cy='42'
          r='3'
          fill='#ffffff'
          stroke='currentColor'
          strokeWidth='1.4'
        />
        <circle
          cx='49'
          cy='44'
          r='2.5'
          fill='#ffffff'
          stroke='currentColor'
          strokeWidth='1.4'
        />
        <path
          d='M53 31L64.5 28.5M66.5 31L63 39.5M52 33.5L59.5 40.5M51.5 43.5L59 42.5'
          stroke='currentColor'
          strokeWidth='1.35'
          strokeLinecap='round'
        />
      </svg>
    ),
  },
  {
    id: 'openai',
    name: 'OpenAI',
    tagKeys: ['Coding', 'Agents', 'Multimodal'],
    bannerClass:
      'bg-[#e38b68] text-[#171717] dark:bg-[#78432f] dark:text-[#fdf2ec]',
    artwork: (
      <svg
        viewBox='0 0 120 84'
        className='h-16 w-24'
        fill='none'
        aria-hidden='true'
      >
        <path
          d='M54 29L74 44L64 47L68 57L62 59L58 49L51 55L54 29Z'
          stroke='currentColor'
          strokeWidth='1.7'
          strokeLinejoin='round'
        />
        <circle cx='50' cy='25' r='3.5' fill='#ffffff' />
        <path
          d='M50 14V19M38 25H44M41.5 16.5L45.5 20.5M58.5 16.5L54.5 20.5M41.5 33.5L45.5 29.5'
          stroke='#ffffff'
          strokeWidth='1.8'
          strokeLinecap='round'
        />
      </svg>
    ),
  },
  {
    id: 'gemini',
    name: 'Gemini',
    badgeKey: 'Featured',
    tagKeys: ['Long context', 'Everyday tasks', 'Cost-efficient'],
    bannerClass:
      'bg-[#efeee8] text-[#1a1918] dark:bg-[#2c2b27] dark:text-[#f2efe8]',
    artwork: (
      <svg
        viewBox='0 0 120 84'
        className='h-16 w-24'
        fill='none'
        aria-hidden='true'
      >
        <path
          d='M60 18V66M36 42H84M43 25L77 59M77 25L43 59'
          stroke='currentColor'
          strokeWidth='1.65'
          strokeLinecap='round'
        />
        <circle cx='60' cy='18' r='2.3' fill='currentColor' />
        <circle cx='60' cy='66' r='2.3' fill='currentColor' />
        <circle cx='36' cy='42' r='2.3' fill='currentColor' />
        <circle cx='84' cy='42' r='2.3' fill='currentColor' />
        <circle cx='43' cy='25' r='2.3' fill='currentColor' />
        <circle cx='77' cy='59' r='2.3' fill='currentColor' />
        <circle cx='77' cy='25' r='2.3' fill='currentColor' />
        <circle cx='43' cy='59' r='2.3' fill='currentColor' />
        <circle
          cx='60'
          cy='42'
          r='5'
          className='fill-[#efeee8] dark:fill-[#2c2b27]'
        />
        <circle cx='60' cy='42' r='2.5' fill='currentColor' />
      </svg>
    ),
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    tagKeys: ['Fastest', 'Low cost', 'High volume'],
    bannerClass:
      'bg-[#c7d8cf] text-[#171717] dark:bg-[#2c4037] dark:text-[#eaf3ee]',
    artwork: (
      <svg
        viewBox='0 0 120 84'
        className='h-16 w-24'
        fill='none'
        aria-hidden='true'
      >
        <path
          d='M35 48C42 36 53 31 66 32C70 25 76 22 83 22C79 27 77 32 76 37C81 39 84 43 85 48C77 49 70 49 63 52C56 55 48 60 39 60C43 55 45 52 46 49C42 49 38 49 35 48Z'
          stroke='currentColor'
          strokeWidth='1.65'
          strokeLinecap='round'
          strokeLinejoin='round'
        />
        <path
          d='M52 38C56 34 62 33 67 35M54 46C60 44 66 43 72 44'
          stroke='currentColor'
          strokeWidth='1.45'
          strokeLinecap='round'
        />
        <circle cx='74' cy='30' r='1.5' fill='currentColor' />
      </svg>
    ),
  },
]

function getGreetingKey():
  | 'Good morning, {{name}}'
  | 'Good afternoon, {{name}}'
  | 'Good evening, {{name}}' {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning, {{name}}'
  if (hour < 18) return 'Good afternoon, {{name}}'
  return 'Good evening, {{name}}'
}

function getSavedSetupGuideExpanded(): boolean | null {
  if (typeof window === 'undefined') return null
  const saved = window.localStorage.getItem(SETUP_GUIDE_VISIBILITY_STORAGE_KEY)
  if (saved === 'expanded') return true
  if (saved === 'collapsed') return false
  return null
}

function saveSetupGuideExpanded(expanded: boolean): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(
    SETUP_GUIDE_VISIBILITY_STORAGE_KEY,
    expanded ? 'expanded' : 'collapsed'
  )
}

function getCurrentOrigin(): string {
  if (typeof window === 'undefined') return ''
  return window.location.origin
}

function normalizeEndpoint(sourceUrl?: string): string {
  const fallback = `${getCurrentOrigin()}/v1/chat/completions`
  const trimmed = sourceUrl?.trim()
  if (!trimmed) return fallback

  const withoutTrailingSlash = trimmed.replace(/\/+$/, '')
  if (withoutTrailingSlash.endsWith('/v1/chat/completions')) {
    return withoutTrailingSlash
  }
  if (withoutTrailingSlash.endsWith('/v1')) {
    return `${withoutTrailingSlash}/chat/completions`
  }
  return `${withoutTrailingSlash}/v1/chat/completions`
}

function getPreferredKey(keys: ApiKey[]): ApiKey | null {
  return keys.find((item) => item.status === 1) ?? keys[0] ?? null
}

function formatDisplayKey(key?: string): string {
  if (!key) return 'sk-...'
  if (key.length <= 14) return key
  return `${key.slice(0, 7)}...${key.slice(-4)}`
}

function buildCurlCommand(args: {
  endpoint: string
  apiKey: string
  model: string
}): string {
  return [
    `curl ${args.endpoint} \\`,
    '  -H "Content-Type: application/json" \\',
    `  -H "Authorization: Bearer ${args.apiKey}" \\`,
    `  -d '{"model":"${args.model}","messages":[{"role":"user","content":"Say hello in one sentence."}]}'`,
  ].join('\n')
}

function StartStepItem(props: { step: StartStep; index: number }) {
  const Icon = props.step.icon

  return (
    <li>
      <Link
        to={props.step.to}
        className='group hover:bg-muted/50 focus-visible:ring-ring flex items-center justify-between gap-3 px-4 py-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset'
      >
        <span className='flex min-w-0 items-center gap-3'>
          <span
            className={cn(
              'flex size-6 shrink-0 items-center justify-center rounded-full border font-mono text-[11px] font-medium tabular-nums transition-colors',
              props.step.completed
                ? 'border-success/40 bg-success/12 text-success'
                : 'border-border bg-card text-muted-foreground group-hover:border-foreground/25 group-hover:text-foreground'
            )}
          >
            {props.step.completed ? (
              <Check className='size-3.5' aria-hidden='true' />
            ) : (
              props.index + 1
            )}
          </span>
          <span className='bg-muted text-muted-foreground group-hover:text-foreground flex size-7 shrink-0 items-center justify-center rounded-md transition-colors'>
            <Icon className='size-3.5' aria-hidden='true' />
          </span>
          <span className='flex min-w-0 flex-col gap-0.5'>
            <span className='text-foreground truncate text-sm font-medium'>
              {props.step.title}
            </span>
            <span className='text-muted-foreground line-clamp-1 text-xs'>
              {props.step.description}
            </span>
          </span>
        </span>
        <ArrowRight
          className='text-muted-foreground/70 group-hover:text-foreground size-4 shrink-0 transition-transform group-hover:translate-x-0.5'
          aria-hidden='true'
        />
      </Link>
    </li>
  )
}

function RequestPreview(props: {
  example: RequestExample
  signals: HeroSignal[]
}) {
  const { t } = useTranslation()
  const shouldReduceMotion = useReducedMotion()
  const [isCopying, setIsCopying] = useState(false)
  const { copyToClipboard } = useCopyToClipboard({ notify: false })
  const previewCurl = buildCurlCommand({
    endpoint: props.example.endpoint,
    apiKey: props.example.displayKey,
    model: props.example.model,
  })
  const previewLines = previewCurl.split('\n')

  const handleCopyRequest = async () => {
    if (!props.example.keyId || isCopying) return

    setIsCopying(true)
    try {
      const result = await fetchTokenKey(props.example.keyId)
      const key = result.success && result.data?.key ? result.data.key : ''
      if (!key) {
        handleServerError(result, t('Failed to copy to clipboard'))
        return
      }

      const realCurl = buildCurlCommand({
        endpoint: props.example.endpoint,
        apiKey: `sk-${key}`,
        model: props.example.model,
      })
      const copied = await copyToClipboard(realCurl)
      if (copied) {
        toast.success(t('Copied to clipboard'))
      } else {
        toast.error(t('Failed to copy to clipboard'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to copy to clipboard'))
    } finally {
      setIsCopying(false)
    }
  }

  return (
    <motion.div
      initial={shouldReduceMotion ? false : { opacity: 0, y: 6 }}
      animate={shouldReduceMotion ? undefined : { opacity: 1, y: 0 }}
      transition={MOTION_TRANSITION.slow}
      className='border-border bg-background/60 flex flex-col overflow-hidden rounded-xl border'
    >
      <div className='border-border bg-card flex items-center justify-between gap-3 border-b px-3.5 py-2.5'>
        <div className='flex min-w-0 items-center gap-2'>
          <TerminalSquare
            className='text-muted-foreground size-4 shrink-0'
            aria-hidden='true'
          />
          <div className='min-w-0'>
            <div className='truncate text-xs font-medium'>
              {t('First API request')}
            </div>
            <div className='text-muted-foreground truncate text-[11px]'>
              {props.example.ready
                ? props.example.keyName
                : t('Create an API key to unlock the real request')}
            </div>
          </div>
        </div>
        {props.example.ready ? (
          <Button
            variant='outline'
            size='sm'
            className='h-7 gap-1.5 px-2.5 text-xs shadow-none'
            disabled={isCopying}
            onClick={handleCopyRequest}
            aria-label={t('Copy ready-to-run curl')}
          >
            <Copy data-icon='inline-start' />
            {isCopying ? t('Loading') : t('Copy')}
          </Button>
        ) : (
          <Button
            size='sm'
            variant='outline'
            className='h-7 px-2.5 text-xs shadow-none'
            render={<Link to='/keys' />}
          >
            {t('Create API Key')}
          </Button>
        )}
      </div>

      <div className='bg-[#1b1a17] px-3.5 py-3 font-mono text-xs leading-relaxed text-[#ebe6dc] dark:bg-[#131210]'>
        <div className='mb-1.5 flex items-center justify-between text-[10.5px] tracking-wider text-[#9d9689] uppercase'>
          <span>cURL</span>
          <span className='truncate font-normal normal-case'>
            {props.example.model}
          </span>
        </div>
        <div className='flex flex-col gap-0.5 overflow-hidden'>
          {previewLines.map((line) => (
            <code
              key={line}
              className='truncate text-[#ebe6dc]/90'
              title={line}
            >
              {line}
            </code>
          ))}
        </div>
      </div>

      <div className='divide-border/70 bg-card divide-y px-3.5'>
        {props.signals.map((signal) => {
          const Icon = signal.icon

          return (
            <div
              key={signal.label}
              className='flex items-center justify-between gap-3 py-2'
            >
              <span className='text-muted-foreground flex min-w-0 items-center gap-2 text-xs'>
                <Icon className='size-3.5 shrink-0' aria-hidden='true' />
                <span className='truncate'>{signal.label}</span>
              </span>
              <span className='inline-flex shrink-0 items-center gap-1.5 text-xs font-medium'>
                <span
                  className={cn(
                    'size-1.5 rounded-full',
                    signal.active ? 'bg-success' : 'bg-muted-foreground/40'
                  )}
                  aria-hidden='true'
                />
                <span className='text-foreground/85'>{signal.value}</span>
              </span>
            </div>
          )
        })}
      </div>
    </motion.div>
  )
}

function QuickActionItem(props: { action: QuickAction }) {
  const Icon = props.action.icon

  return (
    <Button
      variant='ghost'
      className='group border-border bg-background/50 hover:bg-muted/60 h-auto w-full justify-between rounded-lg border px-3 py-2.5 text-left font-normal'
      render={<Link to={props.action.to} />}
    >
      <span className='flex min-w-0 flex-1 items-center gap-2.5'>
        <Icon
          className='text-muted-foreground group-hover:text-foreground size-4 shrink-0'
          aria-hidden='true'
        />
        <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
          <span className='text-foreground truncate text-xs font-medium'>
            {props.action.title}
          </span>
          <span className='text-muted-foreground line-clamp-1 text-[11px]'>
            {props.action.description}
          </span>
        </span>
      </span>
      <ArrowRight
        className='text-muted-foreground/60 group-hover:text-foreground size-3.5 shrink-0'
        aria-hidden='true'
      />
    </Button>
  )
}

function CompactQuickAction(props: { action: QuickAction }) {
  const Icon = props.action.icon

  return (
    <Button
      variant='outline'
      size='sm'
      className='h-8 min-w-24 gap-1.5 px-2.5 shadow-none'
      render={<Link to={props.action.to} />}
    >
      <Icon data-icon='inline-start' />
      <span>{props.action.title}</span>
    </Button>
  )
}

export function OverviewDashboard() {
  const { t } = useTranslation()
  const setupGuideId = useId()
  const setupGuideToggleRef = useRef<HTMLButtonElement>(null)
  const user = useAuthStore((state) => state.auth.user)
  const { status } = useStatus()
  const { items: apiInfoItems } = useApiInfo()
  const { items: announcements } = useAnnouncements()
  const {
    apiInfo: showApiInfoPanel,
    announcements: showAnnouncementsPanel,
    faq: showFAQPanel,
    uptimeKuma: showUptimePanel,
  } = useDashboardContentVisibility()
  const [manualSetupGuideExpanded, setManualSetupGuideExpanded] = useState<
    boolean | null
  >(() => getSavedSetupGuideExpanded())
  const [noticeDismissed, setNoticeDismissed] = useState(false)
  const [selectedNotice, setSelectedNotice] = useState<AnnouncementItem | null>(
    null
  )

  const requestCount = Number(user?.request_count ?? 0)
  const remainQuota = Number(user?.quota ?? 0)
  const usedQuota = Number(user?.used_quota ?? 0)
  const isAdmin = Boolean(user?.role && user.role >= ROLE.ADMIN)
  const displayName = user?.display_name || user?.username || t('Developer')

  const docsUrl =
    typeof status?.docs_link === 'string' && status.docs_link.trim() !== ''
      ? status.docs_link.trim()
      : DEFAULT_DOCS_URL

  const apiKeysQuery = useQuery({
    queryKey: ['dashboard', 'overview', 'api-keys'],
    queryFn: async () => {
      const result = requireServerSuccess(await getApiKeys({ p: 1, size: 10 }))
      return result.success ? (result.data?.items ?? []) : []
    },
    staleTime: 60 * 1000,
  })

  const modelsQuery = useQuery({
    queryKey: ['dashboard', 'overview', 'user-models'],
    queryFn: async () => {
      const result = requireServerSuccess(await getUserModels())
      return result.success ? (result.data ?? []) : []
    },
    staleTime: 5 * 60 * 1000,
  })

  const preferredKey = useMemo(
    () => getPreferredKey(apiKeysQuery.data ?? []),
    [apiKeysQuery.data]
  )

  const startSteps = useMemo<StartStep[]>(
    () => [
      {
        title: t('Create API Key'),
        description: t('Create a key for your app or service'),
        to: '/keys',
        icon: KeyRound,
        completed: Boolean(preferredKey),
      },
      {
        title: t('Add credits'),
        description: t('Keep enough balance before production traffic'),
        to: '/wallet',
        icon: CreditCard,
        completed: remainQuota > 0 || usedQuota > 0,
      },
      {
        title: t('Send a request'),
        description: t('Verify routing with Playground or your client'),
        to: '/playground',
        icon: TerminalSquare,
        completed: requestCount > 0,
      },
    ],
    [preferredKey, remainQuota, requestCount, t, usedQuota]
  )

  const quickActions = useMemo<QuickAction[]>(
    () => [
      {
        title: t('API Keys'),
        description: t('Create a key for your app or service'),
        to: '/keys',
        icon: KeyRound,
      },
      {
        title: t('Channels'),
        description: t('Configure upstream providers and routing.'),
        to: '/channels',
        icon: RadioTower,
        adminOnly: true,
      },
      {
        title: t('Usage Logs'),
        description: t('Inspect requests, errors, and billing details'),
        to: '/usage-logs',
        icon: FileText,
      },
      {
        title: t('Pricing'),
        description: t('Review model rates before scaling traffic'),
        to: '/pricing',
        icon: BookOpen,
      },
    ],
    [t]
  )

  const visibleQuickActions = useMemo(
    () => quickActions.filter((action) => !action.adminOnly || isAdmin),
    [isAdmin, quickActions]
  )

  const resourceCards = useMemo<QuickAction[]>(() => {
    const base: QuickAction[] = [
      {
        title: t('API Keys'),
        description: t('Create a key for your app or service'),
        to: '/keys',
        icon: KeyRound,
      },
      {
        title: t('Usage Logs'),
        description: t('Inspect requests, errors, and billing details'),
        to: '/usage-logs',
        icon: FileText,
      },
      {
        title: t('Pricing'),
        description: t('Review model rates before scaling traffic'),
        to: '/pricing',
        icon: BookOpen,
      },
    ]

    if (isAdmin) {
      base.push({
        title: t('Channels'),
        description: t('Configure upstream providers and routing.'),
        to: '/channels',
        icon: RadioTower,
      })
    } else {
      base.push({
        title: t('Playground'),
        description: t('Verify routing with Playground or your client'),
        to: '/playground',
        icon: TerminalSquare,
      })
    }

    return base
  }, [isAdmin, t])

  const heroSignals = useMemo<HeroSignal[]>(
    () => [
      {
        label: t('Route active'),
        value: apiInfoItems.length > 0 ? t('Online') : t('Current domain'),
        icon: RadioTower,
        active: true,
      },
      {
        label: t('Auth configured'),
        value: preferredKey ? t('Secured') : t('Needs API key'),
        icon: ShieldCheck,
        active: Boolean(preferredKey),
      },
      {
        label: t('Model selected'),
        value: modelsQuery.data?.[0] ?? t('Loading'),
        icon: Timer,
        active: Boolean(modelsQuery.data?.[0]),
      },
    ],
    [apiInfoItems.length, modelsQuery.data, preferredKey, t]
  )

  const requestExample = useMemo<RequestExample>(() => {
    const endpoint = normalizeEndpoint(apiInfoItems[0]?.url)
    const model = modelsQuery.data?.[0] ?? 'gpt-4o-mini'
    const keyName = preferredKey?.name ?? t('No API key yet')
    const ready = Boolean(preferredKey?.id && model)

    return {
      endpoint,
      model,
      keyName,
      keyId: preferredKey?.id,
      displayKey: preferredKey
        ? formatDisplayKey(`sk-${preferredKey.key}`)
        : 'sk-...',
      ready,
    }
  }, [apiInfoItems, modelsQuery.data, preferredKey, t])

  const completedStepCount = startSteps.filter((step) => step.completed).length
  const setupComplete = completedStepCount === startSteps.length
  const setupStatusReady = apiKeysQuery.isFetched && Boolean(user)
  const setupGuideExpanded =
    manualSetupGuideExpanded ?? (setupStatusReady && !setupComplete)
  const showLeftContentPanels =
    isAdmin || showApiInfoPanel || showAnnouncementsPanel || showFAQPanel
  const showContentPanels = showLeftContentPanels || showUptimePanel
  const topAnnouncement =
    showAnnouncementsPanel && !noticeDismissed ? announcements[0] : undefined

  const handleSetupGuideToggle = () => {
    const nextExpanded = !setupGuideExpanded
    setManualSetupGuideExpanded(nextExpanded)
    saveSetupGuideExpanded(nextExpanded)
    if (!nextExpanded && setupComplete) {
      setupGuideToggleRef.current?.focus()
    }
  }

  return (
    <div className='flex min-h-0 flex-1 flex-col overflow-auto'>
      {topAnnouncement && (
        <div className='border-border bg-card flex items-center justify-between gap-3 border-b px-4 py-2 sm:px-6'>
          <div className='flex min-w-0 items-center gap-2 text-[13px]'>
            <Info
              className='text-muted-foreground size-4 shrink-0'
              aria-hidden='true'
            />
            <span className='truncate'>
              {getPreviewText(topAnnouncement.content)}
            </span>
          </div>
          <div className='flex shrink-0 items-center gap-1.5'>
            <Button
              size='sm'
              className='h-7 rounded-md px-3 text-xs font-medium'
              onClick={() => setSelectedNotice(topAnnouncement)}
            >
              {t('Learn more')}
            </Button>
            <Button
              variant='ghost'
              size='icon-xs'
              className='text-muted-foreground hover:text-foreground size-7'
              onClick={() => setNoticeDismissed(true)}
              aria-label={t('Dismiss')}
            >
              <X className='size-3.5' aria-hidden='true' />
            </Button>
          </div>
        </div>
      )}

      <div className='flex w-full flex-1 flex-col px-4 pt-2 pb-10 sm:px-7 sm:pt-4 lg:px-8'>
        <div className='mb-5 flex flex-wrap items-center justify-between gap-3'>
          <h1 className='text-[22px] font-medium tracking-[-0.02em] sm:text-[24px]'>
            {t(getGreetingKey(), { name: displayName })}
          </h1>

          <div className='flex flex-wrap items-center gap-2'>
            {setupStatusReady && setupComplete && (
              <Button
                ref={setupGuideToggleRef}
                variant='outline'
                size='icon-sm'
                className='size-8 rounded-lg shadow-none'
                aria-label={t('Setup guide')}
                title={t('Setup guide')}
                aria-expanded={setupGuideExpanded}
                aria-controls={setupGuideId}
                onClick={handleSetupGuideToggle}
              >
                <BookOpen className='size-4 stroke-[1.6]' aria-hidden='true' />
              </Button>
            )}
            <Button
              variant='outline'
              size='sm'
              className='h-8 gap-1.5 rounded-lg px-3 text-[13px] font-medium shadow-none'
              render={<Link to='/keys' />}
            >
              <KeyRound className='size-3.5 stroke-[1.7]' aria-hidden='true' />
              <span>{t('Get API key')}</span>
            </Button>
            <Button
              size='sm'
              className='h-8 gap-1.5 rounded-lg px-3.5 text-[13px] font-medium shadow-none'
              render={<Link to='/playground' />}
            >
              <Sparkles className='size-3.5 stroke-[1.7]' aria-hidden='true' />
              <span>{t('Messages')}</span>
            </Button>
          </div>
        </div>

        <SummaryCards hasApiKey={Boolean(preferredKey)} />

        <div id={setupGuideId} hidden={!setupGuideExpanded} className='mt-5'>
          {setupGuideExpanded && (
            <CardStaggerContainer className='grid items-stretch gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]'>
              <CardStaggerItem className='bg-card border-border flex flex-col overflow-hidden rounded-xl border'>
                <div className='border-border flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3.5 sm:px-5'>
                  <div className='flex flex-col gap-0.5'>
                    <h3 className='text-sm font-semibold tracking-tight'>
                      {t('Build on your API gateway in minutes')}
                    </h3>
                    <p className='text-muted-foreground text-xs'>
                      {t(
                        'A focused home for keys, balance, routing, and service health.'
                      )}
                    </p>
                  </div>
                  <div className='flex items-center gap-2'>
                    <Button
                      variant='outline'
                      size='sm'
                      className='h-7.5 rounded-lg text-xs shadow-none'
                      aria-expanded={setupGuideExpanded}
                      aria-controls={setupGuideId}
                      onClick={handleSetupGuideToggle}
                    >
                      <ChevronUp data-icon='inline-start' />
                      {t('Hide setup guide')}
                    </Button>
                    <Button
                      size='sm'
                      className='h-7.5 rounded-lg text-xs shadow-none'
                      render={<Link to='/keys' />}
                    >
                      <KeyRound data-icon='inline-start' />
                      {t('Create API Key')}
                    </Button>
                  </div>
                </div>

                <div className='grid flex-1 gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_24rem]'>
                  <ol className='divide-border border-border bg-background/50 divide-y self-start overflow-hidden rounded-xl border'>
                    {startSteps.map((step, index) => (
                      <StartStepItem
                        key={step.title}
                        step={step}
                        index={index}
                      />
                    ))}
                  </ol>

                  <RequestPreview
                    example={requestExample}
                    signals={heroSignals}
                  />
                </div>
              </CardStaggerItem>

              <CardStaggerItem className='bg-card border-border flex flex-col overflow-hidden rounded-xl border'>
                <div className='border-border border-b px-4 py-3.5'>
                  <div className='text-muted-foreground text-[11px] font-medium'>
                    {t('Recommended actions')}
                  </div>
                  <div className='mt-0.5 text-sm font-semibold'>
                    {t('Keep the platform ready')}
                  </div>
                </div>
                <div className='flex flex-1 flex-col gap-2 p-3.5'>
                  {visibleQuickActions.map((action) => (
                    <QuickActionItem key={action.title} action={action} />
                  ))}
                </div>
              </CardStaggerItem>
            </CardStaggerContainer>
          )}
        </div>

        {!setupGuideExpanded && !setupComplete && (
          <div className='bg-card border-border mt-4 rounded-xl border px-4 py-3 sm:px-5'>
            <div className='flex flex-wrap items-center justify-between gap-3'>
              <div className='flex min-w-0 items-center gap-3'>
                <span className='bg-muted text-foreground flex size-7 shrink-0 items-center justify-center rounded-md'>
                  <Check className='text-success size-3.5' aria-hidden='true' />
                </span>
                <div className='min-w-0'>
                  <div className='flex items-center gap-2'>
                    <span className='truncate text-sm font-medium'>
                      {t('Setup guide')}
                    </span>
                    <span className='text-muted-foreground bg-muted rounded-md px-2 py-0.5 text-xs'>
                      {t('Setup progress: {{completed}}/{{total}}', {
                        completed: completedStepCount,
                        total: startSteps.length,
                      })}
                    </span>
                  </div>
                  <p className='text-muted-foreground line-clamp-1 text-xs'>
                    {t('Setup guide is collapsed. Expand it anytime.')}
                  </p>
                </div>
              </div>

              <div className='flex flex-wrap items-center gap-2'>
                {visibleQuickActions.map((action) => (
                  <CompactQuickAction key={action.title} action={action} />
                ))}
                <Button
                  variant='outline'
                  size='sm'
                  className='h-8 min-w-28 shadow-none'
                  aria-expanded={setupGuideExpanded}
                  aria-controls={setupGuideId}
                  onClick={handleSetupGuideToggle}
                >
                  <ChevronDown data-icon='inline-start' />
                  {t('Show setup guide')}
                </Button>
              </div>
            </div>
          </div>
        )}

        <section className='mt-7' aria-labelledby='overview-models-heading'>
          <div className='mb-3 flex items-center justify-between gap-2'>
            <h2
              id='overview-models-heading'
              className='text-[14px] font-semibold tracking-[-0.01em]'
            >
              {t('Models')}
            </h2>
            <Link
              to='/pricing'
              className='text-muted-foreground hover:text-foreground text-xs underline underline-offset-4 transition-colors'
            >
              {t('Compare models')}
            </Link>
          </div>

          <div className='grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4'>
            {FEATURED_MODEL_CARDS.map((card) => (
              <Link
                key={card.id}
                to='/pricing'
                className='group bg-card border-border hover:border-foreground/20 flex flex-col overflow-hidden rounded-xl border transition-colors'
              >
                <div
                  className={cn(
                    'flex h-28 items-center justify-center px-4 transition-transform duration-200 group-hover:scale-[1.02]',
                    card.bannerClass
                  )}
                >
                  {card.artwork}
                </div>
                <div className='flex flex-1 flex-col gap-2.5 p-3.5'>
                  <div className='flex items-center gap-2'>
                    <span className='text-[14px] font-semibold tracking-[-0.01em]'>
                      {card.name}
                    </span>
                    {card.badgeKey && (
                      <span className='rounded bg-[#dbeafe] px-1.5 py-0.5 text-[10.5px] font-medium text-[#1d5ca8] dark:bg-[#1e3a5f] dark:text-[#93c5fd]'>
                        {t(card.badgeKey)}
                      </span>
                    )}
                  </div>
                  <div className='flex flex-wrap gap-1.5'>
                    {card.tagKeys.map((tagKey) => (
                      <span
                        key={tagKey}
                        className='bg-muted text-muted-foreground rounded-md px-2 py-0.5 text-[11px]'
                      >
                        {t(tagKey)}
                      </span>
                    ))}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>

        <section className='mt-7' aria-labelledby='overview-resources-heading'>
          <div className='mb-3'>
            <h2
              id='overview-resources-heading'
              className='text-[14px] font-semibold tracking-[-0.01em]'
            >
              {t('Resources')}
            </h2>
          </div>

          <div className='grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4'>
            {resourceCards.map((resource) => {
              const Icon = resource.icon
              return (
                <Link
                  key={resource.title}
                  to={resource.to}
                  className='group bg-card border-border hover:border-foreground/20 flex flex-col gap-2 rounded-xl border p-4 transition-colors'
                >
                  <div className='flex items-center gap-2'>
                    <Icon
                      className='text-muted-foreground group-hover:text-foreground size-4 shrink-0 stroke-[1.6] transition-colors'
                      aria-hidden='true'
                    />
                    <span className='truncate text-[13.5px] font-medium'>
                      {resource.title}
                    </span>
                  </div>
                  <p className='text-muted-foreground line-clamp-3 text-xs leading-relaxed'>
                    {resource.description}
                  </p>
                </Link>
              )
            })}
          </div>
        </section>

        {showContentPanels && (
          <CardStaggerContainer
            className={cn(
              'mt-7 grid grid-cols-1 gap-4',
              showLeftContentPanels &&
                showUptimePanel &&
                'xl:grid-cols-[minmax(0,1fr)_20rem]'
            )}
          >
            {showLeftContentPanels && (
              <div
                className={cn(
                  'grid min-w-0 grid-cols-1 gap-4',
                  (showApiInfoPanel ||
                    showAnnouncementsPanel ||
                    showFAQPanel) &&
                    'lg:grid-cols-2'
                )}
              >
                {isAdmin && (
                  <CardStaggerItem className='lg:col-span-2'>
                    <PerformanceHealthPanel />
                  </CardStaggerItem>
                )}
                {showApiInfoPanel && (
                  <CardStaggerItem>
                    <ApiInfoPanel />
                  </CardStaggerItem>
                )}
                {showAnnouncementsPanel && (
                  <CardStaggerItem>
                    <AnnouncementsPanel />
                  </CardStaggerItem>
                )}
                {showFAQPanel && (
                  <CardStaggerItem>
                    <FAQPanel />
                  </CardStaggerItem>
                )}
              </div>
            )}
            {showUptimePanel && (
              <CardStaggerItem>
                <UptimePanel />
              </CardStaggerItem>
            )}
          </CardStaggerContainer>
        )}

        <footer className='text-muted-foreground mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 pt-2 text-xs'>
          <Link
            to='/pricing'
            className='hover:text-foreground underline-offset-4 transition-colors hover:underline'
          >
            {t('Models & Pricing')}
          </Link>
          <a
            href={docsUrl}
            target='_blank'
            rel='noopener noreferrer'
            className='hover:text-foreground underline-offset-4 transition-colors hover:underline'
          >
            {t('Documentation')}
          </a>
          <Link
            to='/about'
            className='hover:text-foreground underline-offset-4 transition-colors hover:underline'
          >
            {t('About')}
          </Link>
        </footer>
      </div>

      <AnnouncementDetailModal
        open={Boolean(selectedNotice)}
        onOpenChange={(open) => {
          if (!open) setSelectedNotice(null)
        }}
        announcement={selectedNotice}
      />
    </div>
  )
}
