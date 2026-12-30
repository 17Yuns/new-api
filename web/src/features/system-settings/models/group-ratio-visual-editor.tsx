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
  AlertTriangle,
  ChevronDown,
  ImagePlus,
  Palette,
  RefreshCw,
  Search,
  ShieldCheck,
  TrendingUp,
  X,
  Info,
  Plus,
  Trash2,
} from 'lucide-react'
import { Reorder } from 'motion/react'
import {
  useEffect,
  useState,
  useMemo,
  useCallback,
  memo,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { AutoGroupOrderItem } from '@/components/auto-group-order-item'
import { StaticDataTable } from '@/components/data-table/static/static-data-table'
import { StaticRowActions } from '@/components/data-table/static/static-row-actions'
import { Dialog } from '@/components/dialog'
import {
  sideDrawerContentClassName,
  sideDrawerFormClassName,
  sideDrawerHeaderClassName,
} from '@/components/drawer-layout'
import { EmptyState } from '@/components/empty-state'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { Combobox } from '@/components/ui/combobox'
import { Input } from '@/components/ui/input'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group'
import { Label } from '@/components/ui/label'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { UserGroupBadge } from '@/components/user-group-badge'
import { evaluateUserGroupAutoPromote } from '@/features/users/api'
import { toIntlLocale } from '@/i18n/languages'
import { formatCurrencyFromUSD } from '@/lib/currency'
import { formatNumber } from '@/lib/format'
import {
  formatGroupAccessRuleSummary,
  validAccessRule,
  parseGroupAccessRulesMap,
  serializeGroupAccessRule,
  type GroupAccessRuleConfig,
} from '@/lib/group-access-rule'
import { handleServerError } from '@/lib/handle-server-error'
import { getLobeIcon, getLobeIconNames } from '@/lib/lobe-icon'
import { requireServerSuccess } from '@/lib/server-error-message'
import {
  hasPositivePromoteThreshold,
  normalizeBadgeConfig,
  type UserGroupAutoPromoteConfig,
  type UserGroupBadgeConfig,
} from '@/lib/user-group-badge'
import { cn } from '@/lib/utils'
import { useSystemConfigStore } from '@/stores/system-config-store'

import { safeJsonParse } from '../utils/json-parser'
import { GroupSpecialUsableRulesEditor } from './group-special-usable-editor'
import { PricingGroupAccessRuleSheet } from './pricing-group-access-rule-sheet'
import {
  UserGroupConfigSheet,
  type UserGroupConfigTab,
} from './user-group-config-sheet'

export type GroupSettingsSection =
  | 'user-groups'
  | 'pricing'
  | 'overrides'
  | 'visibility'
  | 'auto'

type UserGroupConfigJson = {
  description?: string
  wallet_concurrency?: number
  request_limit?: number
  request_window_minutes?: number
  discount_ratio?: number
  topup_ratio?: number
  default_pricing_group?: string
  extra_pricing_groups?: string[]
  excluded_pricing_groups?: string[]
  badge?: UserGroupBadgeConfig
  auto_promote?: UserGroupAutoPromoteConfig
}

type UserGroupRow = {
  isDefault: boolean
  _id: string
  name: string
  description: string
  walletConcurrency: string
  requestLimit: string
  requestWindowMinutes: string
  discountRatio: string
  topupRatio: string
  defaultPricingGroup: string
  extraPricingGroups: string[]
  excludedPricingGroups: string[]
  badge?: UserGroupBadgeConfig
  autoPromote?: UserGroupAutoPromoteConfig
}

type GroupRatioVisualEditorProps = {
  onInvalidUserRows?: (invalid: boolean) => void
  onInvalidPricingRows?: (invalid: boolean) => void
  section: GroupSettingsSection
  onSectionChange: (section: GroupSettingsSection) => void
  defaultUseAutoGroupField: ReactNode
  userGroups?: string
  groupRatio: string
  topupGroupRatio: string
  userUsableGroups: string
  groupIcons?: string
  groupAccessRules?: string
  groupGroupRatio: string
  autoGroups: string
  maxTokenAutoGroupsField: ReactNode
  groupSpecialUsableGroup: string
  onChange: (field: string, value: string) => void
}

type GroupPricingRow = {
  _id: string
  name: string
  icon: string
  ratio: string
  selectable: boolean
  description: string
  accessRule?: GroupAccessRuleConfig
}

const POPULAR_GROUP_ICONS = [
  { id: 'Claude.Color', label: 'Claude' },
  { id: 'OpenAI.Color', label: 'OpenAI' },
  { id: 'Gemini.Color', label: 'Gemini' },
  { id: 'DeepSeek.Color', label: 'DeepSeek' },
  { id: 'Qwen.Color', label: 'Qwen' },
  { id: 'Grok.Color', label: 'Grok' },
  { id: 'Meta.Color', label: 'Meta' },
  { id: 'Mistral.Color', label: 'Mistral' },
  { id: 'Zhipu.Color', label: 'Zhipu' },
  { id: 'Moonshot.Color', label: 'Kimi' },
  { id: 'Doubao.Color', label: 'Doubao' },
  { id: 'Minimax.Color', label: 'MiniMax' },
] as const

type RegistryEntry = {
  name: string
  ratio: number
}

const sectionCardClassName = 'min-w-0 shadow-none'
const sectionHeaderClassName = 'gap-2 border-b'

let groupPricingIdCounter = 0
function createGroupPricingId() {
  groupPricingIdCounter += 1
  return `gpr_${groupPricingIdCounter}`
}

function validGroupRatio(value: string, positive = false): boolean {
  const ratio = Number(value)
  return (
    value.trim() !== '' &&
    Number.isFinite(ratio) &&
    ratio <= 1000 &&
    (positive ? ratio > 0 : ratio >= 0)
  )
}

function normalizeRatio(value: unknown): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 1
}

function parseRatioMap(value: string): Record<string, number> {
  return safeJsonParse<Record<string, number>>(value, {
    fallback: {},
    silent: true,
  })
}

function parseUsableMap(value: string): Record<string, string> {
  return safeJsonParse<Record<string, string>>(value, {
    fallback: {},
    silent: true,
  })
}

function parseNestedRatioMap(
  value: string
): Record<string, Record<string, number>> {
  return safeJsonParse<Record<string, Record<string, number>>>(value, {
    fallback: {},
    silent: true,
  })
}

function parseUserGroupsMap(
  value: string
): Record<string, UserGroupConfigJson> {
  return safeJsonParse<Record<string, UserGroupConfigJson>>(value, {
    fallback: {},
    silent: true,
  })
}

let userGroupRowIdCounter = 0
function createUserGroupRowId() {
  userGroupRowIdCounter += 1
  return `ugr_${userGroupRowIdCounter}`
}

function buildUserGroupRows(
  userGroups: string,
  topupGroupRatio: string
): UserGroupRow[] {
  const map = parseUserGroupsMap(userGroups)
  const topupMap = parseRatioMap(topupGroupRatio)
  const names = Object.keys(map)
  if (names.length === 0) return []
  return names.map((name) => {
    const cfg = map[name] ?? {}
    const topup =
      cfg.topup_ratio ?? (Object.hasOwn(topupMap, name) ? topupMap[name] : 1)
    return {
      _id: createUserGroupRowId(),
      isDefault: name === 'default',
      name,
      description: String(cfg.description ?? ''),
      walletConcurrency: String(cfg.wallet_concurrency ?? 0),
      requestLimit: String(cfg.request_limit ?? 0),
      requestWindowMinutes: String(cfg.request_window_minutes ?? 0),
      discountRatio: String(normalizeRatio(cfg.discount_ratio ?? 1)),
      topupRatio: String(normalizeRatio(topup)),
      defaultPricingGroup: String(cfg.default_pricing_group ?? 'default'),
      extraPricingGroups: Array.isArray(cfg.extra_pricing_groups)
        ? cfg.extra_pricing_groups
        : [],
      excludedPricingGroups: Array.isArray(cfg.excluded_pricing_groups)
        ? cfg.excluded_pricing_groups
        : [],
      badge: cfg.badge ? { ...cfg.badge } : undefined,
      autoPromote: cfg.auto_promote
        ? {
            ...cfg.auto_promote,
            allowed_source_groups: Array.isArray(
              cfg.auto_promote.allowed_source_groups
            )
              ? [...cfg.auto_promote.allowed_source_groups]
              : [],
          }
        : undefined,
    }
  })
}

function serializeBadgeField(
  raw?: UserGroupBadgeConfig
): UserGroupBadgeConfig | undefined {
  if (!raw) return undefined
  const label = raw.label?.trim() || undefined
  const icon = raw.icon || undefined
  const style = raw.style && raw.style !== 'default' ? raw.style : undefined
  const color = raw.color?.trim() || undefined
  const gradientFrom = raw.gradient_from?.trim() || undefined
  const gradientVia = raw.gradient_via?.trim() || undefined
  const gradientTo = raw.gradient_to?.trim() || undefined
  const textColor = raw.text_color?.trim() || undefined
  const avatarMode =
    raw.avatar_mode && raw.avatar_mode !== 'none' ? raw.avatar_mode : undefined
  const hasGradient = Boolean(
    style === 'gradient' ||
    style === 'shimmer' ||
    (style === 'glow' && (gradientFrom || gradientTo))
  )
  const gradientAngle =
    hasGradient &&
    typeof raw.gradient_angle === 'number' &&
    Number.isFinite(raw.gradient_angle)
      ? Math.max(0, Math.min(360, Math.round(raw.gradient_angle)))
      : undefined

  if (
    !label &&
    !icon &&
    !style &&
    !color &&
    !gradientFrom &&
    !gradientVia &&
    !gradientTo &&
    !textColor &&
    !avatarMode
  ) {
    return undefined
  }

  return {
    ...(label ? { label } : {}),
    ...(icon ? { icon } : {}),
    ...(style ? { style } : {}),
    ...(color ? { color } : {}),
    ...(gradientFrom ? { gradient_from: gradientFrom } : {}),
    ...(gradientVia ? { gradient_via: gradientVia } : {}),
    ...(gradientTo ? { gradient_to: gradientTo } : {}),
    ...(gradientAngle !== undefined ? { gradient_angle: gradientAngle } : {}),
    ...(textColor ? { text_color: textColor } : {}),
    ...(avatarMode ? { avatar_mode: avatarMode } : {}),
  }
}

function serializeAutoPromoteField(
  raw?: UserGroupAutoPromoteConfig
): UserGroupAutoPromoteConfig | undefined {
  if (!raw) return undefined
  const sources = (raw.allowed_source_groups ?? [])
    .map((s) => s.trim())
    .filter(Boolean)
  const minUsed =
    raw.min_used_quota && raw.min_used_quota > 0 ? raw.min_used_quota : 0
  const minTopup =
    raw.min_topup_amount && raw.min_topup_amount > 0 ? raw.min_topup_amount : 0
  const minReqs =
    raw.min_request_count && raw.min_request_count > 0
      ? Math.round(raw.min_request_count)
      : 0
  const minAff =
    raw.min_aff_count && raw.min_aff_count > 0
      ? Math.round(raw.min_aff_count)
      : 0
  const priority =
    raw.priority && raw.priority > 0
      ? Math.min(10000, Math.round(raw.priority))
      : 0

  if (
    !raw.enabled &&
    minUsed === 0 &&
    minTopup === 0 &&
    minReqs === 0 &&
    minAff === 0 &&
    priority === 0 &&
    sources.length === 0
  ) {
    return undefined
  }

  return {
    enabled: Boolean(raw.enabled),
    ...(priority > 0 ? { priority } : {}),
    match_mode: raw.match_mode === 'any' ? 'any' : 'all',
    ...(minUsed > 0 ? { min_used_quota: minUsed } : {}),
    ...(minTopup > 0 ? { min_topup_amount: minTopup } : {}),
    ...(minReqs > 0 ? { min_request_count: minReqs } : {}),
    ...(minAff > 0 ? { min_aff_count: minAff } : {}),
    ...(sources.length > 0 ? { allowed_source_groups: sources } : {}),
  }
}

function duplicateGroupNames(rows: { name: string }[]): string[] {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const row of rows) {
    const name = row.name.trim()
    if (name && seen.has(name)) duplicates.add(name)
    seen.add(name)
  }
  return [...duplicates]
}

function serializeUserGroupRows(rows: UserGroupRow[]) {
  const userGroups: Record<string, UserGroupConfigJson> = {}
  const topupGroupRatio: Record<string, number> = {}
  for (const row of rows) {
    const name = row.name.trim()
    if (!name) continue
    const discountRatio = normalizeRatio(row.discountRatio)
    const topupRatio = normalizeRatio(row.topupRatio)
    const entry: UserGroupConfigJson = {
      description: row.description.trim(),
      ...(Number(row.walletConcurrency) > 0
        ? { wallet_concurrency: Number(row.walletConcurrency) }
        : {}),
      ...(Number(row.requestLimit) > 0
        ? { request_limit: Number(row.requestLimit) }
        : {}),
      ...(Number(row.requestWindowMinutes) > 0
        ? { request_window_minutes: Number(row.requestWindowMinutes) }
        : {}),
      discount_ratio: discountRatio,
      topup_ratio: topupRatio,
      default_pricing_group: row.defaultPricingGroup.trim() || 'default',
    }
    if (row.extraPricingGroups.length > 0) {
      entry.extra_pricing_groups = row.extraPricingGroups
    }
    if (row.excludedPricingGroups.length > 0) {
      entry.excluded_pricing_groups = row.excludedPricingGroups
    }
    const serializedBadge = serializeBadgeField(row.badge)
    if (serializedBadge) {
      entry.badge = serializedBadge
    }
    const serializedAutoPromote = serializeAutoPromoteField(row.autoPromote)
    if (serializedAutoPromote) {
      entry.auto_promote = serializedAutoPromote
    }
    userGroups[name] = entry
    topupGroupRatio[name] = topupRatio
  }
  return {
    UserGroups: JSON.stringify(userGroups, null, 2),
    TopupGroupRatio: JSON.stringify(topupGroupRatio, null, 2),
  }
}

function userGroupSignature(rows: UserGroupRow[]): string {
  return JSON.stringify(
    parseUserGroupsMap(serializeUserGroupRows(rows).UserGroups)
  )
}

function invalidPricingRows(rows: GroupPricingRow[]): boolean {
  return (
    rows.some(
      (row) =>
        !row.name.trim() ||
        (Boolean(row.accessRule) &&
          ['auto', 'all'].includes(row.name.trim())) ||
        !validGroupRatio(row.ratio) ||
        !validAccessRule(row.accessRule)
    ) || duplicateGroupNames(rows).length > 0
  )
}

function buildGroupPricingRows(
  groupRatio: string,
  userUsableGroups: string,
  groupIcons: string,
  groupAccessRules: string
): GroupPricingRow[] {
  const ratioMap = parseRatioMap(groupRatio)
  const usableMap = parseUsableMap(userUsableGroups)
  const iconMap = parseUsableMap(groupIcons)
  const accessRuleMap = parseGroupAccessRulesMap(groupAccessRules)
  const names = Object.keys(ratioMap)

  return names.map((name) => ({
    _id: createGroupPricingId(),
    name,
    icon: String(iconMap[name] ?? ''),
    ratio: String(normalizeRatio(ratioMap[name])),
    selectable: Object.hasOwn(usableMap, name),
    description: String(usableMap[name] ?? ''),
    accessRule: accessRuleMap[name] ? { ...accessRuleMap[name] } : undefined,
  }))
}

function serializeGroupPricingRows(
  rows: GroupPricingRow[],
  autoDescription?: string,
  autoIcon?: string
) {
  const groupRatio: Record<string, number> = Object.create(null)
  const userUsableGroups: Record<string, string> = Object.create(null)
  const groupIcons: Record<string, string> = Object.create(null)
  const groupAccessRules: Record<string, GroupAccessRuleConfig> =
    Object.create(null)
  // Auto controls routing and is not a separately priced pool.
  if (autoDescription !== undefined) userUsableGroups.auto = autoDescription
  if (autoIcon !== undefined) groupIcons.auto = autoIcon

  for (const row of rows) {
    const name = row.name.trim()
    if (!name) continue
    groupRatio[name] = normalizeRatio(row.ratio)
    if (row.selectable) {
      userUsableGroups[name] = row.description
    }
    const icon = row.icon.trim()
    if (icon !== '') {
      groupIcons[name] = icon
    }
    const serializedRule = serializeGroupAccessRule(row.accessRule)
    if (serializedRule) {
      groupAccessRules[name] = serializedRule
    }
  }

  return {
    GroupRatio: JSON.stringify(groupRatio, null, 2),
    UserUsableGroups: JSON.stringify(userUsableGroups, null, 2),
    GroupIcons: JSON.stringify(groupIcons, null, 2),
    GroupAccessRules: JSON.stringify(groupAccessRules, null, 2),
  }
}

function groupPricingSignature(
  rows: GroupPricingRow[],
  autoDescription?: string,
  autoIcon?: string
): string {
  const serialized = serializeGroupPricingRows(rows, autoDescription, autoIcon)
  return JSON.stringify({
    groupRatio: parseRatioMap(serialized.GroupRatio),
    userUsableGroups: parseUsableMap(serialized.UserUsableGroups),
    groupIcons: parseUsableMap(serialized.GroupIcons),
    groupAccessRules: parseGroupAccessRulesMap(serialized.GroupAccessRules),
  })
}

function sourceGroupPricingSignature(
  groupRatio: string,
  userUsableGroups: string,
  groupIcons: string,
  groupAccessRules: string
): string {
  return JSON.stringify({
    groupRatio: parseRatioMap(groupRatio),
    userUsableGroups: parseUsableMap(userUsableGroups),
    groupIcons: parseUsableMap(groupIcons),
    groupAccessRules: parseGroupAccessRulesMap(groupAccessRules),
  })
}

function roundRatioProduct(a: number, b: number): number {
  return Math.round(a * b * 1_000_000) / 1_000_000
}

function GroupIconPicker(props: {
  groupName: string
  value: string
  onChange: (icon: string) => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const allIconOptions = useMemo(() => {
    if (!open) return []
    return getLobeIconNames().map((name) => ({
      value: name,
      label: name,
      icon: getLobeIcon(name, 16),
    }))
  }, [open])

  const displayName = props.value ? props.value.split('.')[0] : ''

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type='button'
            variant='outline'
            size='sm'
            aria-label={`${t('Model logo')}: ${props.groupName || t('Group name')}`}
            className='h-9 w-full justify-between gap-1.5 rounded-md px-2 font-normal shadow-none'
          />
        }
      >
        <span className='flex min-w-0 items-center gap-1.5'>
          {props.value ? (
            <>
              <span
                className='flex size-4 shrink-0 items-center justify-center'
                aria-hidden='true'
              >
                {getLobeIcon(props.value, 16)}
              </span>
              <span className='truncate text-xs font-medium'>
                {displayName}
              </span>
            </>
          ) : (
            <>
              <ImagePlus
                className='text-muted-foreground/70 size-3.5 shrink-0'
                aria-hidden='true'
              />
              <span className='text-muted-foreground truncate text-xs'>
                {t('Select logo')}
              </span>
            </>
          )}
        </span>
        <ChevronDown
          className='text-muted-foreground/60 size-3 shrink-0'
          aria-hidden='true'
        />
      </PopoverTrigger>
      <PopoverContent align='start' className='w-80 space-y-3 p-3'>
        <div className='flex items-center justify-between gap-2'>
          <span className='text-foreground text-xs font-medium'>
            {t('Model logo')}
          </span>
          {props.value && (
            <Button
              type='button'
              variant='ghost'
              size='sm'
              className='h-6 px-2 text-xs'
              onClick={() => {
                props.onChange('')
                setOpen(false)
              }}
            >
              {t('Clear')}
            </Button>
          )}
        </div>

        <div className='grid grid-cols-4 gap-1.5'>
          {POPULAR_GROUP_ICONS.map((preset) => {
            const active = props.value === preset.id
            return (
              <button
                key={preset.id}
                type='button'
                onClick={() => {
                  props.onChange(preset.id)
                  setOpen(false)
                }}
                className={cn(
                  'flex flex-col items-center gap-1 rounded-lg border px-1.5 py-2 text-[11px] transition-colors',
                  active
                    ? 'border-foreground/35 bg-accent text-foreground font-medium'
                    : 'border-border/60 bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                )}
              >
                <span
                  className='flex size-5 items-center justify-center'
                  aria-hidden='true'
                >
                  {getLobeIcon(preset.id, 18)}
                </span>
                <span className='max-w-full truncate'>{preset.label}</span>
              </button>
            )
          })}
        </div>

        <Combobox
          options={allIconOptions}
          value={props.value}
          onValueChange={(next) => {
            props.onChange(next ?? '')
            setOpen(false)
          }}
          allowCustomValue
          searchPlaceholder={t('Search icons or enter an icon key')}
          emptyText={t('No matching icons')}
          className='w-full'
        />
      </PopoverContent>
    </Popover>
  )
}

function UnknownGroupBadge() {
  const { t } = useTranslation()
  return (
    <StatusBadge variant='danger' copyable={false}>
      <AlertTriangle className='mr-1 h-3 w-3' />
      {t('Not in pricing table')}
    </StatusBadge>
  )
}

type GroupNameSelectProps = {
  options: string[]
  value: string | null
  placeholder: string
  onValueChange: (value: string) => void
  className?: string
}

function GroupNameSelect(props: GroupNameSelectProps) {
  const options = useMemo(() => {
    if (props.value && !props.options.includes(props.value)) {
      return [props.value, ...props.options]
    }
    return props.options
  }, [props.options, props.value])

  return (
    <Combobox
      options={options.map((name) => ({ value: name, label: name }))}
      value={props.value}
      onValueChange={(value) => {
        if (value) props.onValueChange(value)
      }}
      className={props.className ?? 'w-48'}
      placeholder={props.placeholder}
      aria-label={props.placeholder}
    />
  )
}

export const GroupRatioVisualEditor = memo(function GroupRatioVisualEditor({
  section,
  onSectionChange,
  onInvalidUserRows,
  onInvalidPricingRows,
  defaultUseAutoGroupField,
  userGroups = '{}',
  groupRatio,
  topupGroupRatio,
  userUsableGroups,
  groupIcons = '{}',
  groupAccessRules = '{}',
  groupGroupRatio,
  autoGroups,
  maxTokenAutoGroupsField,
  groupSpecialUsableGroup,
  onChange,
}: GroupRatioVisualEditorProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const [detailGroup, setDetailGroup] = useState<string | null>(null)

  const userGroupMap = useMemo(
    () => parseUserGroupsMap(userGroups),
    [userGroups]
  )
  const userGroupNames = useMemo(
    () => Object.keys(userGroupMap),
    [userGroupMap]
  )
  const userDiscountByName = useMemo(() => {
    const map = new Map<string, number>()
    for (const [name, cfg] of Object.entries(userGroupMap)) {
      map.set(name, normalizeRatio(cfg?.discount_ratio ?? 1))
    }
    return map
  }, [userGroupMap])

  const registry = useMemo<RegistryEntry[]>(() => {
    const ratioMap = parseRatioMap(groupRatio)
    return Object.keys(ratioMap).map((name) => ({
      name,
      ratio: normalizeRatio(ratioMap[name]),
    }))
  }, [groupRatio])

  const registryNames = useMemo(
    () => registry.map((entry) => entry.name),
    [registry]
  )

  // Auto groups
  const autoGroupsList = useMemo(() => {
    const groups = safeJsonParse<unknown>(autoGroups, {
      fallback: [],
      context: 'auto groups',
    })
    return Array.isArray(groups) &&
      groups.every((item) => typeof item === 'string')
      ? groups
      : []
  }, [autoGroups])

  const handleAutoGroupAdd = useCallback(
    (name: string) => {
      if (autoGroupsList.includes(name)) return
      onChange('AutoGroups', JSON.stringify([...autoGroupsList, name], null, 2))
    },
    [autoGroupsList, onChange]
  )

  const handleAutoGroupDelete = useCallback(
    (index: number) => {
      const list = autoGroupsList.filter((_, i) => i !== index)
      onChange('AutoGroups', JSON.stringify(list, null, 2))
    },
    [autoGroupsList, onChange]
  )

  const handleAutoGroupMove = useCallback(
    (index: number, direction: 'up' | 'down') => {
      const list = [...autoGroupsList]
      const newIndex = direction === 'up' ? index - 1 : index + 1
      if (newIndex < 0 || newIndex >= list.length) return
      ;[list[index], list[newIndex]] = [list[newIndex], list[index]]
      onChange('AutoGroups', JSON.stringify(list, null, 2))
    },
    [autoGroupsList, onChange]
  )

  const autoGroupCandidates = useMemo(
    () => registryNames.filter((name) => !autoGroupsList.includes(name)),
    [registryNames, autoGroupsList]
  )

  return (
    <Tabs
      value={section}
      onValueChange={(value) => onSectionChange(value as GroupSettingsSection)}
      className='min-w-0 gap-5'
    >
      <div className='min-w-0 overflow-x-auto pb-1'>
        <TabsList aria-label={t('Group settings')} className='w-full min-w-max'>
          <TabsTrigger value='user-groups' className='px-3'>
            {t('User groups')}
          </TabsTrigger>
          <TabsTrigger value='pricing' className='px-3'>
            {t('Pricing groups')}
          </TabsTrigger>
          <TabsTrigger value='overrides' className='px-3'>
            {t('Special ratio rules')}
          </TabsTrigger>
          <TabsTrigger value='visibility' className='px-3'>
            {t('Group visibility')}
          </TabsTrigger>
          <TabsTrigger value='auto' className='px-3'>
            {t('Auto group order')}
          </TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value='user-groups' keepMounted>
        <UserGroupsTable
          onInvalidRows={onInvalidUserRows}
          userGroups={userGroups}
          topupGroupRatio={topupGroupRatio}
          pricingGroupNames={registryNames}
          onChange={onChange}
        />
      </TabsContent>
      <TabsContent value='pricing' keepMounted>
        <GroupPricingTable
          onInvalidRows={onInvalidPricingRows}
          groupRatio={groupRatio}
          userUsableGroups={userUsableGroups}
          groupIcons={groupIcons}
          groupAccessRules={groupAccessRules}
          onChange={onChange}
          onShowDetail={setDetailGroup}
        />
      </TabsContent>
      <TabsContent value='overrides' keepMounted>
        <GroupOverrideRules
          registry={registry}
          userGroupNames={userGroupNames}
          userDiscountByName={userDiscountByName}
          groupGroupRatio={groupGroupRatio}
          onChange={onChange}
        />
      </TabsContent>
      <TabsContent value='visibility' keepMounted>
        <GroupSpecialUsableRulesEditor
          value={groupSpecialUsableGroup}
          groupOptions={registryNames}
          userGroupOptions={userGroupNames}
          onChange={(value) => onChange('GroupSpecialUsableGroup', value)}
        />
      </TabsContent>
      <TabsContent value='auto' keepMounted>
        <Card className={sectionCardClassName}>
          <CardHeader className={sectionHeaderClassName}>
            <CardTitle>{t('Auto group order')}</CardTitle>
            <CardDescription>
              {t(
                'Priority order for tokens in the auto group. The system tries groups from top to bottom.'
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className='grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,0.7fr)]'>
            <div className='flex min-w-0 flex-col gap-3'>
              <GroupNameSelect
                options={autoGroupCandidates}
                value={null}
                className='w-full'
                placeholder={t('Add group')}
                onValueChange={handleAutoGroupAdd}
              />
              {autoGroupsList.length === 0 ? (
                <EmptyState
                  className='min-h-40'
                  title={t('No auto groups configured')}
                  description={t(
                    'Add groups in the order they should be tried.'
                  )}
                />
              ) : (
                <Reorder.Group
                  as='ol'
                  axis='y'
                  values={autoGroupsList}
                  onReorder={(groups) =>
                    onChange('AutoGroups', JSON.stringify(groups, null, 2))
                  }
                  aria-label={t('Auto group order')}
                  className='flex flex-col gap-2'
                >
                  {autoGroupsList.map((group, index) => (
                    <AutoGroupOrderItem
                      key={group}
                      group={group}
                      index={index}
                      count={autoGroupsList.length}
                      onMove={handleAutoGroupMove}
                      onRemove={() => handleAutoGroupDelete(index)}
                      leading={
                        <span className='text-muted-foreground w-5 shrink-0 text-center text-sm tabular-nums'>
                          {formatNumber(index + 1, locale)}
                        </span>
                      }
                    >
                      {!registryNames.includes(group) && <UnknownGroupBadge />}
                    </AutoGroupOrderItem>
                  ))}
                </Reorder.Group>
              )}
            </div>
            <div className='bg-muted/20 flex min-w-0 flex-col gap-4 self-start rounded-lg border p-4'>
              {defaultUseAutoGroupField}
              <Separator />
              {maxTokenAutoGroupsField}
            </div>
          </CardContent>
        </Card>
      </TabsContent>

      <GroupDetailSheet
        groupName={detailGroup}
        onOpenChange={(open) => {
          if (!open) setDetailGroup(null)
        }}
        registry={registry}
        topupGroupRatio={topupGroupRatio}
        userUsableGroups={userUsableGroups}
        groupGroupRatio={groupGroupRatio}
        autoGroups={autoGroupsList}
        groupSpecialUsableGroup={groupSpecialUsableGroup}
      />
    </Tabs>
  )
})

type UserGroupsTableProps = {
  onInvalidRows?: (invalid: boolean) => void
  userGroups: string
  topupGroupRatio: string
  pricingGroupNames: string[]
  onChange: (field: string, value: string) => void
}

function formatAutoPromoteSummary(
  rule: UserGroupAutoPromoteConfig | undefined,
  locale: string | undefined,
  t: (key: string) => string
): string | null {
  if (!rule?.enabled) return null
  const parts: string[] = []
  if (rule.min_used_quota && rule.min_used_quota > 0) {
    parts.push(
      `${t('Spend')} ≥ ${formatCurrencyFromUSD(rule.min_used_quota, { locale, abbreviate: false })}`
    )
  }
  if (rule.min_topup_amount && rule.min_topup_amount > 0) {
    parts.push(
      `${t('Top-up')} ≥ ${formatCurrencyFromUSD(rule.min_topup_amount, { locale, abbreviate: false })}`
    )
  }
  if (rule.min_request_count && rule.min_request_count > 0) {
    parts.push(`${formatNumber(rule.min_request_count, locale)} ${t('req')}`)
  }
  if (rule.min_aff_count && rule.min_aff_count > 0) {
    parts.push(`${formatNumber(rule.min_aff_count, locale)} ${t('invites')}`)
  }
  if (parts.length === 0) return t('Needs threshold')
  const separator = rule.match_mode === 'any' ? ' / ' : ' + '
  return parts.join(separator)
}

function UserGroupsTable({
  onInvalidRows,
  userGroups,
  topupGroupRatio,
  pricingGroupNames,
  onChange,
}: UserGroupsTableProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  // Subscribe to currency settings so auto-promotion summary re-renders when display currency changes.
  useSystemConfigStore((state) => state.config.currency)
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState<UserGroupRow[]>(() =>
    buildUserGroupRows(userGroups, topupGroupRatio)
  )
  const [editingRowId, setEditingRowId] = useState<string | null>(null)
  const [editingTab, setEditingTab] = useState<UserGroupConfigTab>('badge')
  const [evaluating, setEvaluating] = useState(false)

  const incomingSignature = JSON.stringify(parseUserGroupsMap(userGroups))
  const [prevSignature, setPrevSignature] = useState(incomingSignature)
  if (prevSignature !== incomingSignature) {
    setPrevSignature(incomingSignature)
    if (userGroupSignature(rows) !== incomingSignature) {
      setRows(buildUserGroupRows(userGroups, topupGroupRatio))
    }
  }

  const emitRows = useCallback(
    (nextRows: UserGroupRow[]) => {
      setRows(nextRows)
      const invalid =
        nextRows.some(
          (row) =>
            !row.name.trim() ||
            [
              row.walletConcurrency,
              row.requestLimit,
              row.requestWindowMinutes,
            ].some(
              (raw) => !Number.isSafeInteger(Number(raw)) || Number(raw) < 0
            ) ||
            (Number(row.requestLimit) > 0 &&
              Number(row.requestWindowMinutes) < 1) ||
            !validGroupRatio(row.discountRatio) ||
            !validGroupRatio(row.topupRatio, true)
        ) || duplicateGroupNames(nextRows).length > 0
      onInvalidRows?.(invalid)
      if (invalid) return
      const serialized = serializeUserGroupRows(nextRows)
      onChange('UserGroups', serialized.UserGroups)
      onChange('TopupGroupRatio', serialized.TopupGroupRatio)
    },
    [onChange, onInvalidRows]
  )

  const updateRow = useCallback(
    (
      id: string,
      field:
        | 'name'
        | 'description'
        | 'walletConcurrency'
        | 'requestLimit'
        | 'requestWindowMinutes'
        | 'discountRatio'
        | 'topupRatio'
        | 'defaultPricingGroup',
      value: string
    ) => {
      emitRows(
        rows.map((row) => (row._id === id ? { ...row, [field]: value } : row))
      )
    },
    [emitRows, rows]
  )

  const updateRowBadge = useCallback(
    (id: string, badge?: UserGroupBadgeConfig) => {
      emitRows(rows.map((row) => (row._id === id ? { ...row, badge } : row)))
    },
    [emitRows, rows]
  )

  const updateRowAutoPromote = useCallback(
    (id: string, autoPromote?: UserGroupAutoPromoteConfig) => {
      emitRows(
        rows.map((row) => (row._id === id ? { ...row, autoPromote } : row))
      )
    },
    [emitRows, rows]
  )

  const openConfigSheet = useCallback((id: string, tab: UserGroupConfigTab) => {
    setEditingRowId(id)
    setEditingTab(tab)
  }, [])

  const handleEvaluateAutoPromote = useCallback(async () => {
    setEvaluating(true)
    try {
      const response = await evaluateUserGroupAutoPromote()
      requireServerSuccess(response)
      const checked = response.data?.checked ?? 0
      const promoted = response.data?.promoted ?? 0
      toast.success(
        t('Evaluated {{checked}} users, promoted {{promoted}}', {
          checked: formatNumber(checked, locale),
          promoted: formatNumber(promoted, locale),
        })
      )
    } catch (error) {
      handleServerError(error)
    } finally {
      setEvaluating(false)
    }
  }, [locale, t])

  const addRow = useCallback(() => {
    setSearch('')
    const existingNames = new Set(rows.map((row) => row.name))
    let index = 1
    let name = `tier_${index}`
    while (existingNames.has(name)) {
      index += 1
      name = `tier_${index}`
    }
    emitRows([
      ...rows,
      {
        _id: createUserGroupRowId(),
        isDefault: false,
        name,
        description: '',
        walletConcurrency: '0',
        requestLimit: '0',
        requestWindowMinutes: '0',
        discountRatio: '1',
        topupRatio: '1',
        defaultPricingGroup: pricingGroupNames.includes('default')
          ? 'default'
          : (pricingGroupNames[0] ?? 'default'),
        extraPricingGroups: [],
        excludedPricingGroups: [],
      },
    ])
  }, [emitRows, pricingGroupNames, rows])

  const removeRow = useCallback(
    (id: string) => {
      emitRows(rows.filter((row) => row._id !== id))
    },
    [emitRows, rows]
  )

  const duplicateNames = useMemo(() => duplicateGroupNames(rows), [rows])

  const allUserGroupNames = useMemo(
    () => rows.map((row) => row.name.trim()).filter(Boolean),
    [rows]
  )

  const hasAnyAutoPromote = useMemo(
    () => rows.some((row) => row.autoPromote?.enabled),
    [rows]
  )

  const editingRow = useMemo(
    () => rows.find((row) => row._id === editingRowId) ?? null,
    [editingRowId, rows]
  )

  const query = search.trim().toLowerCase()
  const visibleRows = rows.filter(
    (row) =>
      !query ||
      row.name.toLowerCase().includes(query) ||
      row.description.toLowerCase().includes(query)
  )

  return (
    <Card className={sectionCardClassName}>
      <CardHeader className={sectionHeaderClassName}>
        <div className='flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between'>
          <div>
            <CardTitle>{t('User groups')}</CardTitle>
            <CardDescription>
              {t(
                'Membership tiers assigned to users. Effective billing ratio = user group discount × pricing group ratio (unless overridden).'
              )}
            </CardDescription>
          </div>
          <div className='flex flex-wrap items-center gap-2 sm:self-start'>
            {hasAnyAutoPromote && (
              <Button
                type='button'
                variant='outline'
                size='sm'
                disabled={evaluating}
                onClick={handleEvaluateAutoPromote}
              >
                <RefreshCw
                  className={cn('mr-2 h-4 w-4', evaluating && 'animate-spin')}
                  aria-hidden='true'
                />
                {evaluating ? t('Evaluating...') : t('Evaluate auto-promotion')}
              </Button>
            )}
            <Button onClick={addRow} size='sm'>
              <Plus className='mr-2 h-4 w-4' />
              {t('Add user group')}
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className='flex min-w-0 flex-col gap-4'>
          <InputGroup className='max-w-sm'>
            <InputGroupAddon>
              <Search aria-hidden='true' />
            </InputGroupAddon>
            <InputGroupInput
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label={t('Search user groups')}
              placeholder={t('Search user groups')}
            />
            {search && (
              <InputGroupAddon align='inline-end'>
                <InputGroupButton
                  size='icon-xs'
                  aria-label={t('Clear search')}
                  onClick={() => setSearch('')}
                >
                  <X aria-hidden='true' />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>

          <StaticDataTable
            tableClassName='min-w-[1080px]'
            tableProps={{ 'aria-label': t('User groups') }}
            data={visibleRows}
            getRowKey={(row) => row._id}
            emptyClassName='text-muted-foreground h-20 text-sm'
            emptyContent={
              <EmptyState
                className='min-h-40'
                title={
                  query
                    ? t('No results found')
                    : t('No user groups yet. Add a user group to get started.')
                }
              />
            }
            columns={[
              {
                id: 'name',
                header: t('User group name'),
                className: 'min-w-36',
                cell: (row) => (
                  <Input
                    value={row.name}
                    disabled={row.isDefault}
                    aria-label={t('User group name')}
                    onChange={(event) =>
                      updateRow(row._id, 'name', event.target.value)
                    }
                    aria-invalid={
                      !row.name.trim() ||
                      duplicateNames.includes(row.name.trim())
                    }
                  />
                ),
              },
              {
                id: 'badge',
                header: t('Identity badge'),
                className: 'min-w-40',
                cell: (row) => {
                  const normalizedBadge = normalizeBadgeConfig(row.badge)
                  return (
                    <Button
                      type='button'
                      variant='outline'
                      size='sm'
                      aria-label={`${t('Configure badge')}: ${row.name || t('User group name')}`}
                      onClick={() => openConfigSheet(row._id, 'badge')}
                      className='h-9 w-full justify-between gap-2 px-2.5 font-normal shadow-none'
                    >
                      <span className='flex min-w-0 items-center'>
                        {normalizedBadge ? (
                          <UserGroupBadge
                            group={row.name || 'tier'}
                            badge={normalizedBadge}
                            size='sm'
                          />
                        ) : (
                          <span className='text-muted-foreground flex items-center gap-1.5 text-xs'>
                            <Palette
                              className='size-3.5 shrink-0'
                              aria-hidden='true'
                            />
                            {t('Customize')}
                          </span>
                        )}
                      </span>
                      <ChevronDown
                        className='text-muted-foreground/60 size-3 shrink-0'
                        aria-hidden='true'
                      />
                    </Button>
                  )
                },
              },
              {
                id: 'discount-ratio',
                header: t('Discount ratio'),
                className: 'w-28',
                cell: (row) => (
                  <Input
                    type='number'
                    min={0}
                    step={0.0001}
                    value={row.discountRatio}
                    aria-invalid={!validGroupRatio(row.discountRatio)}
                    aria-label={t('Discount ratio')}
                    onChange={(event) =>
                      updateRow(row._id, 'discountRatio', event.target.value)
                    }
                  />
                ),
              },
              {
                id: 'topup-ratio',
                header: t('Top-up ratio'),
                className: 'w-28',
                cell: (row) => (
                  <Input
                    type='number'
                    min={0.0001}
                    step={0.0001}
                    value={row.topupRatio}
                    aria-invalid={!validGroupRatio(row.topupRatio, true)}
                    aria-label={t('Top-up ratio')}
                    onChange={(event) =>
                      updateRow(row._id, 'topupRatio', event.target.value)
                    }
                  />
                ),
              },
              {
                id: 'account-limits',
                header: t('Account limits'),
                className: 'min-w-64',
                cell: (row) => (
                  <div className='grid gap-1'>
                    {(
                      [
                        ['walletConcurrency', t('Wallet concurrency')],
                        ['requestLimit', t('Requests per account')],
                        ['requestWindowMinutes', t('Window in minutes')],
                      ] as const
                    ).map(([key, label]) => {
                      const min =
                        key === 'requestWindowMinutes' &&
                        Number(row.requestLimit) > 0
                          ? 1
                          : 0
                      return (
                        <label
                          key={key}
                          className='flex items-center justify-between gap-2 text-xs'
                        >
                          {label}
                          <Input
                            className='w-24'
                            type='number'
                            min={min}
                            step={1}
                            aria-label={label}
                            value={row[key]}
                            aria-invalid={
                              Number(row[key]) < min ||
                              !Number.isSafeInteger(Number(row[key]))
                            }
                            onChange={(event) =>
                              updateRow(row._id, key, event.target.value)
                            }
                          />
                        </label>
                      )
                    })}
                    <span className='text-muted-foreground text-xs'>
                      {t('Set a limit to zero to disable it.')}
                    </span>
                  </div>
                ),
              },
              {
                id: 'default-pricing-group',
                header: t('Default pricing group'),
                className: 'w-40',
                cell: (row) => (
                  <GroupNameSelect
                    className='w-full'
                    options={pricingGroupNames}
                    value={row.defaultPricingGroup || null}
                    placeholder={t('Select a group')}
                    onValueChange={(value) =>
                      updateRow(row._id, 'defaultPricingGroup', value)
                    }
                  />
                ),
              },
              {
                id: 'auto-promote',
                header: t('Auto-promotion'),
                className: 'min-w-44',
                cell: (row) => {
                  const summary = formatAutoPromoteSummary(
                    row.autoPromote,
                    locale,
                    t
                  )
                  const missingThreshold =
                    Boolean(row.autoPromote?.enabled) &&
                    !hasPositivePromoteThreshold(row.autoPromote)
                  return (
                    <Button
                      type='button'
                      variant='outline'
                      size='sm'
                      disabled={row.isDefault}
                      aria-label={`${t('Configure auto-promotion')}: ${row.name || t('User group name')}`}
                      onClick={() => openConfigSheet(row._id, 'promote')}
                      className={cn(
                        'h-9 w-full justify-between gap-1.5 px-2.5 font-normal shadow-none',
                        missingThreshold && 'border-warning text-warning'
                      )}
                    >
                      <span className='flex min-w-0 items-center gap-1.5'>
                        <TrendingUp
                          className={cn(
                            'size-3.5 shrink-0',
                            summary
                              ? 'text-primary'
                              : 'text-muted-foreground/70'
                          )}
                          aria-hidden='true'
                        />
                        <span
                          className={cn(
                            'truncate text-xs',
                            summary
                              ? 'text-foreground font-medium'
                              : 'text-muted-foreground'
                          )}
                        >
                          {row.isDefault
                            ? t('Base tier')
                            : (summary ?? t('Disabled'))}
                        </span>
                      </span>
                      {!row.isDefault && (
                        <ChevronDown
                          className='text-muted-foreground/60 size-3 shrink-0'
                          aria-hidden='true'
                        />
                      )}
                    </Button>
                  )
                },
              },
              {
                id: 'description',
                header: t('Description'),
                className: 'min-w-44',
                cell: (row) => (
                  <Input
                    value={row.description}
                    aria-label={t('Description')}
                    placeholder={t('Group description')}
                    onChange={(event) =>
                      updateRow(row._id, 'description', event.target.value)
                    }
                  />
                ),
              },
              {
                id: 'actions',
                header: t('Actions'),
                className: 'text-right',
                cellClassName: 'text-right',
                cell: (row) => (
                  <div className='flex justify-end gap-1'>
                    <Button
                      variant='ghost'
                      size='sm'
                      disabled={row.isDefault}
                      onClick={() => removeRow(row._id)}
                      aria-label={t('Delete')}
                    >
                      <Trash2 className='h-4 w-4' />
                    </Button>
                  </div>
                ),
              },
            ]}
          />

          <UserGroupConfigSheet
            open={editingRow !== null}
            tab={editingTab}
            onTabChange={setEditingTab}
            onOpenChange={(open) => {
              if (!open) setEditingRowId(null)
            }}
            groupName={editingRow?.name ?? ''}
            allUserGroupNames={allUserGroupNames}
            badge={editingRow?.badge}
            autoPromote={editingRow?.autoPromote}
            onBadgeChange={(next) => {
              if (editingRow) updateRowBadge(editingRow._id, next)
            }}
            onAutoPromoteChange={(next) => {
              if (editingRow) updateRowAutoPromote(editingRow._id, next)
            }}
          />

          {duplicateNames.length > 0 && (
            <p className='text-destructive text-sm'>
              {t('Duplicate group names: {{names}}', {
                names: duplicateNames.join(', '),
              })}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

type GroupPricingTableProps = {
  onInvalidRows?: (invalid: boolean) => void
  groupRatio: string
  userUsableGroups: string
  groupIcons: string
  groupAccessRules: string
  onChange: (field: string, value: string) => void
  onShowDetail: (name: string) => void
}

function GroupPricingTable({
  onInvalidRows,
  groupRatio,
  userUsableGroups,
  groupIcons,
  groupAccessRules,
  onChange,
  onShowDetail,
}: GroupPricingTableProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  // Subscribe to currency settings so access rule summaries update live on currency change.
  useSystemConfigStore((state) => state.config.currency)
  const [search, setSearch] = useState('')
  const [editingRuleRowId, setEditingRuleRowId] = useState<string | null>(null)
  const [rows, setRows] = useState<GroupPricingRow[]>(() =>
    buildGroupPricingRows(
      groupRatio,
      userUsableGroups,
      groupIcons,
      groupAccessRules
    )
  )

  const autoDescription = parseUsableMap(userUsableGroups).auto
  const autoIcon = parseUsableMap(groupIcons).auto
  const incomingSignature = sourceGroupPricingSignature(
    groupRatio,
    userUsableGroups,
    groupIcons,
    groupAccessRules
  )
  const [prevSignature, setPrevSignature] = useState(incomingSignature)
  if (prevSignature !== incomingSignature) {
    setPrevSignature(incomingSignature)
    if (
      groupPricingSignature(rows, autoDescription, autoIcon) !==
      incomingSignature
    ) {
      setRows(
        buildGroupPricingRows(
          groupRatio,
          userUsableGroups,
          groupIcons,
          groupAccessRules
        )
      )
    }
  }

  const invalid = invalidPricingRows(rows)
  useEffect(() => {
    onInvalidRows?.(invalid)
  }, [invalid, onInvalidRows])

  const emitRows = useCallback(
    (nextRows: GroupPricingRow[]) => {
      setRows(nextRows)
      if (invalidPricingRows(nextRows)) return
      const serialized = serializeGroupPricingRows(
        nextRows,
        autoDescription,
        autoIcon
      )
      onChange('GroupRatio', serialized.GroupRatio)
      onChange('UserUsableGroups', serialized.UserUsableGroups)
      onChange('GroupIcons', serialized.GroupIcons)
      onChange('GroupAccessRules', serialized.GroupAccessRules)
    },
    [onChange, autoDescription, autoIcon]
  )

  const updateRow = useCallback(
    (
      id: string,
      field: Exclude<keyof GroupPricingRow, '_id' | 'accessRule'>,
      value: string | number | boolean
    ) => {
      emitRows(
        rows.map((row) => (row._id === id ? { ...row, [field]: value } : row))
      )
    },
    [emitRows, rows]
  )

  const updateRowAccessRule = useCallback(
    (id: string, accessRule?: GroupAccessRuleConfig) => {
      emitRows(
        rows.map((row) => (row._id === id ? { ...row, accessRule } : row))
      )
    },
    [emitRows, rows]
  )

  const editingRuleRow = useMemo(
    () => rows.find((row) => row._id === editingRuleRowId) ?? null,
    [editingRuleRowId, rows]
  )

  const addRow = useCallback(() => {
    setSearch('')
    const existingNames = new Set(rows.map((row) => row.name))
    let index = 1
    let name = `group_${index}`
    while (existingNames.has(name)) {
      index += 1
      name = `group_${index}`
    }
    emitRows([
      {
        _id: createGroupPricingId(),
        name,
        icon: '',
        ratio: '1',
        selectable: true,
        description: '',
      },
      ...rows,
    ])
  }, [emitRows, rows])

  const removeRow = useCallback(
    (id: string) => {
      emitRows(rows.filter((row) => row._id !== id))
    },
    [emitRows, rows]
  )

  const duplicateNames = useMemo(() => duplicateGroupNames(rows), [rows])

  const query = search.trim().toLowerCase()
  const visibleRows = rows.filter(
    (row) =>
      !query ||
      row.name.toLowerCase().includes(query) ||
      row.description.toLowerCase().includes(query)
  )

  return (
    <Card className={sectionCardClassName}>
      <CardHeader className={sectionHeaderClassName}>
        <div className='flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between'>
          <div>
            <CardTitle>{t('Pricing groups')}</CardTitle>
            <CardDescription>
              {t(
                'Channel and model pricing pools. Base ratio here multiplies with the user group discount ratio unless overridden.'
              )}
            </CardDescription>
          </div>
          <Button onClick={addRow} size='sm' className='sm:self-start'>
            <Plus className='mr-2 h-4 w-4' />
            {t('Add group')}
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className='flex min-w-0 flex-col gap-4'>
          <InputGroup className='max-w-sm'>
            <InputGroupAddon>
              <Search aria-hidden='true' />
            </InputGroupAddon>
            <InputGroupInput
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label={t('Search groups by name or description')}
              placeholder={t('Search groups by name or description')}
            />
            {search && (
              <InputGroupAddon align='inline-end'>
                <InputGroupButton
                  size='icon-xs'
                  aria-label={t('Clear search')}
                  onClick={() => setSearch('')}
                >
                  <X aria-hidden='true' />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
          <StaticDataTable
            tableClassName='min-w-[1040px]'
            tableProps={{ 'aria-label': t('Pricing groups') }}
            data={visibleRows}
            getRowKey={(row) => row._id}
            emptyClassName='text-muted-foreground h-20 text-sm'
            emptyContent={
              <EmptyState
                className='min-h-40'
                title={
                  query
                    ? t('No results found')
                    : t('No groups yet. Add a group to get started.')
                }
                action={
                  query ? (
                    <Button
                      variant='outline'
                      size='sm'
                      onClick={() => setSearch('')}
                    >
                      {t('Clear search')}
                    </Button>
                  ) : undefined
                }
              />
            }
            columns={[
              {
                id: 'group',
                header: t('Group name'),
                className: 'min-w-40',
                cell: (row) => (
                  <Input
                    value={row.name}
                    aria-label={t('Group name')}
                    onChange={(event) =>
                      updateRow(row._id, 'name', event.target.value)
                    }
                    aria-invalid={
                      !row.name.trim() ||
                      (Boolean(row.accessRule) &&
                        ['auto', 'all'].includes(row.name.trim())) ||
                      duplicateNames.includes(row.name.trim())
                    }
                  />
                ),
              },
              {
                id: 'icon',
                header: t('Model logo'),
                className: 'w-36',
                cell: (row) => (
                  <GroupIconPicker
                    groupName={row.name}
                    value={row.icon}
                    onChange={(icon) => updateRow(row._id, 'icon', icon)}
                  />
                ),
              },
              {
                id: 'ratio',
                header: t('Ratio'),
                className: 'w-28',
                cell: (row) => (
                  <Input
                    type='number'
                    min={0}
                    step={0.0001}
                    value={row.ratio}
                    aria-invalid={!validGroupRatio(row.ratio)}
                    aria-label={t('Ratio')}
                    onChange={(event) =>
                      updateRow(row._id, 'ratio', event.target.value)
                    }
                  />
                ),
              },
              {
                id: 'selectable',
                header: t('User selectable'),
                className: 'w-28 text-center',
                cell: (row) => (
                  <div className='flex justify-center'>
                    <Checkbox
                      checked={row.selectable}
                      onCheckedChange={(checked) =>
                        updateRow(row._id, 'selectable', checked === true)
                      }
                      aria-label={t('User selectable')}
                    />
                  </div>
                ),
              },
              {
                id: 'access-rule',
                header: t('Access rule'),
                className: 'min-w-44',
                cell: (row) => {
                  const summary = formatGroupAccessRuleSummary(
                    row.accessRule,
                    locale,
                    t
                  )
                  const missingThreshold = !validAccessRule(row.accessRule)
                  return (
                    <Button
                      type='button'
                      variant='outline'
                      size='sm'
                      aria-label={`${t('Configure access rule')}: ${row.name || t('Group name')}`}
                      onClick={() => setEditingRuleRowId(row._id)}
                      className={cn(
                        'h-9 w-full justify-between gap-1.5 px-2.5 font-normal shadow-none',
                        missingThreshold && 'border-warning text-warning'
                      )}
                    >
                      <span className='flex min-w-0 items-center gap-1.5'>
                        <ShieldCheck
                          className={cn(
                            'size-3.5 shrink-0',
                            summary
                              ? 'text-primary'
                              : 'text-muted-foreground/70'
                          )}
                          aria-hidden='true'
                        />
                        <span
                          className={cn(
                            'truncate text-xs',
                            summary
                              ? 'text-foreground font-medium'
                              : 'text-muted-foreground'
                          )}
                        >
                          {summary ?? t('Unrestricted')}
                        </span>
                      </span>
                      <ChevronDown
                        className='text-muted-foreground/60 size-3 shrink-0'
                        aria-hidden='true'
                      />
                    </Button>
                  )
                },
              },
              {
                id: 'description',
                header: t('Description'),
                className: 'min-w-56',
                cell: (row) =>
                  row.selectable ? (
                    <Input
                      value={row.description}
                      aria-label={t('Group description')}
                      placeholder={t('Group description')}
                      onChange={(event) =>
                        updateRow(row._id, 'description', event.target.value)
                      }
                    />
                  ) : (
                    <span className='text-muted-foreground px-3 text-sm'>
                      -
                    </span>
                  ),
              },
              {
                id: 'actions',
                header: t('Actions'),
                className: 'text-right',
                cellClassName: 'text-right',
                cell: (row) => (
                  <div className='flex justify-end gap-1'>
                    <Button
                      variant='ghost'
                      size='sm'
                      onClick={() => onShowDetail(row.name.trim())}
                      disabled={!row.name.trim()}
                      aria-label={t('Details')}
                    >
                      <Info className='h-4 w-4' />
                    </Button>
                    <Button
                      variant='ghost'
                      size='sm'
                      onClick={() => removeRow(row._id)}
                      aria-label={t('Delete')}
                    >
                      <Trash2 className='h-4 w-4' />
                    </Button>
                  </div>
                ),
              },
            ]}
          />

          {duplicateNames.length > 0 && (
            <p className='text-destructive text-sm'>
              {t('Duplicate group names: {{names}}', {
                names: duplicateNames.join(', '),
              })}
            </p>
          )}

          <PricingGroupAccessRuleSheet
            open={editingRuleRow !== null}
            onOpenChange={(open) => {
              if (!open) setEditingRuleRowId(null)
            }}
            groupName={editingRuleRow?.name ?? ''}
            rule={editingRuleRow?.accessRule}
            onChange={(next) => {
              if (editingRuleRow) updateRowAccessRule(editingRuleRow._id, next)
            }}
          />
        </div>
      </CardContent>
    </Card>
  )
}

type GroupOverride = {
  targetGroup: string
  ratio: number
}

type GroupOverrideRulesProps = {
  registry: RegistryEntry[]
  userGroupNames: string[]
  userDiscountByName: Map<string, number>
  groupGroupRatio: string
  onChange: (field: string, value: string) => void
}

function GroupOverrideRules({
  registry,
  userGroupNames,
  userDiscountByName,
  groupGroupRatio,
  onChange,
}: GroupOverrideRulesProps) {
  const { t } = useTranslation()
  const [userGroupDialogOpen, setUserGroupDialogOpen] = useState(false)
  const [userGroupInput, setUserGroupInput] = useState<string | null>(null)
  const [overrideDialogOpen, setOverrideDialogOpen] = useState(false)
  const [overrideUserGroup, setOverrideUserGroup] = useState<string | null>(
    null
  )
  const [overrideEditData, setOverrideEditData] =
    useState<GroupOverride | null>(null)

  const registryNames = useMemo(
    () => registry.map((entry) => entry.name),
    [registry]
  )
  const selectableUserGroupNames = useMemo(
    () => (userGroupNames.length > 0 ? userGroupNames : registryNames),
    [userGroupNames, registryNames]
  )

  const baseRatioByName = useMemo(() => {
    const map = new Map<string, number>()
    for (const entry of registry) map.set(entry.name, entry.ratio)
    return map
  }, [registry])

  const groupGroupRatioList = useMemo(() => {
    const map = parseNestedRatioMap(groupGroupRatio)
    return Object.entries(map).map(([userGroup, overrides]) => ({
      userGroup,
      overrides: Object.entries(overrides).map(([targetGroup, ratio]) => ({
        targetGroup,
        ratio,
      })),
    }))
  }, [groupGroupRatio])

  const emitMap = useCallback(
    (map: Record<string, Record<string, number>>) => {
      onChange('GroupGroupRatio', JSON.stringify(map, null, 2))
    },
    [onChange]
  )

  const handleUserGroupSave = useCallback(() => {
    if (!userGroupInput) return
    const map = parseNestedRatioMap(groupGroupRatio)
    if (!map[userGroupInput]) {
      map[userGroupInput] = {}
    }
    emitMap(map)
    setUserGroupDialogOpen(false)
    setUserGroupInput(null)
  }, [userGroupInput, groupGroupRatio, emitMap])

  const handleUserGroupDelete = useCallback(
    (userGroup: string) => {
      const map = parseNestedRatioMap(groupGroupRatio)
      delete map[userGroup]
      emitMap(map)
    },
    [groupGroupRatio, emitMap]
  )

  const handleOverrideAdd = useCallback((userGroup: string) => {
    setOverrideUserGroup(userGroup)
    setOverrideEditData(null)
    setOverrideDialogOpen(true)
  }, [])

  const handleOverrideEdit = useCallback(
    (userGroup: string, override: GroupOverride) => {
      setOverrideUserGroup(userGroup)
      setOverrideEditData(override)
      setOverrideDialogOpen(true)
    },
    []
  )

  const handleOverrideSave = useCallback(
    (targetGroup: string, ratio: number, oldTargetGroup?: string) => {
      if (!overrideUserGroup) return
      const map = parseNestedRatioMap(groupGroupRatio)
      if (!map[overrideUserGroup]) {
        map[overrideUserGroup] = {}
      }
      if (oldTargetGroup && oldTargetGroup !== targetGroup) {
        delete map[overrideUserGroup][oldTargetGroup]
      }
      map[overrideUserGroup][targetGroup] = ratio
      emitMap(map)
      setOverrideDialogOpen(false)
    },
    [overrideUserGroup, groupGroupRatio, emitMap]
  )

  const handleOverrideDelete = useCallback(
    (userGroup: string, targetGroup: string) => {
      const map = parseNestedRatioMap(groupGroupRatio)
      if (map[userGroup]) {
        delete map[userGroup][targetGroup]
        if (Object.keys(map[userGroup]).length === 0) {
          delete map[userGroup]
        }
      }
      emitMap(map)
    },
    [groupGroupRatio, emitMap]
  )

  return (
    <Card className={sectionCardClassName}>
      <CardHeader className={sectionHeaderClassName}>
        <CardTitle>{t('Special ratio rules')}</CardTitle>
        <CardDescription>
          {t(
            'Override the effective billing ratio for a specific (user group, pricing group) pair. Without an override, effective ratio = user group discount × pricing group ratio.'
          )}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className='space-y-4'>
          <Button
            onClick={() => {
              setUserGroupInput(null)
              setUserGroupDialogOpen(true)
            }}
            size='sm'
          >
            <Plus className='mr-2 h-4 w-4' />
            {t('Add user group')}
          </Button>
          {groupGroupRatioList.length === 0 && (
            <EmptyState
              className='min-h-40'
              title={t('No special ratios configured')}
              description={t(
                'Base group ratios apply until you add an override.'
              )}
            />
          )}
          {groupGroupRatioList.length > 0 && (
            <div className='space-y-3'>
              {groupGroupRatioList.map((userGroupData) => (
                <Collapsible key={userGroupData.userGroup}>
                  <div className='rounded-lg border'>
                    <div className='flex items-center justify-between gap-2 p-3'>
                      <CollapsibleTrigger
                        render={
                          <Button
                            variant='ghost'
                            className='h-auto min-w-0 justify-start whitespace-normal'
                          />
                        }
                        aria-label={t('Rules for {{group}}', {
                          group: userGroupData.userGroup,
                        })}
                      >
                        <ChevronDown
                          className='size-4 shrink-0'
                          aria-hidden='true'
                        />
                        <span className='min-w-0 truncate font-semibold'>
                          {userGroupData.userGroup}
                        </span>
                        {!selectableUserGroupNames.includes(
                          userGroupData.userGroup
                        ) && (
                          <AlertTriangle
                            className='text-destructive h-4 w-4'
                            aria-label={t('Not in user groups')}
                          />
                        )}
                        <span className='text-muted-foreground text-sm'>
                          {t('{{count}} override', {
                            count: userGroupData.overrides.length,
                          })}
                        </span>
                      </CollapsibleTrigger>
                      <div className='flex shrink-0 gap-1'>
                        <Button
                          variant='ghost'
                          size='sm'
                          aria-label={t('Add ratio override')}
                          onClick={() =>
                            handleOverrideAdd(userGroupData.userGroup)
                          }
                        >
                          <Plus className='h-4 w-4' />
                        </Button>
                        <Button
                          variant='ghost'
                          size='sm'
                          aria-label={t('Remove {{group}}', {
                            group: userGroupData.userGroup,
                          })}
                          onClick={() =>
                            handleUserGroupDelete(userGroupData.userGroup)
                          }
                        >
                          <Trash2 className='h-4 w-4' />
                        </Button>
                      </div>
                    </div>
                    <CollapsibleContent>
                      {userGroupData.overrides.length > 0 && (
                        <div className='border-t'>
                          <StaticDataTable
                            className='rounded-none border-0'
                            data={userGroupData.overrides}
                            getRowKey={(override) => override.targetGroup}
                            columns={[
                              {
                                id: 'target-group',
                                header: t('Billing group'),
                                cellClassName: 'font-medium',
                                cell: (override) => (
                                  <span className='inline-flex max-w-48 items-center gap-1.5'>
                                    <span
                                      className='truncate'
                                      title={override.targetGroup}
                                    >
                                      {override.targetGroup}
                                    </span>
                                    {!registryNames.includes(
                                      override.targetGroup
                                    ) && (
                                      <AlertTriangle
                                        className='text-destructive h-3.5 w-3.5'
                                        aria-label={t('Not in pricing table')}
                                      />
                                    )}
                                  </span>
                                ),
                              },
                              {
                                id: 'ratio',
                                header: t('Ratio'),
                                cell: (override) => {
                                  const baseRatio = baseRatioByName.get(
                                    override.targetGroup
                                  )
                                  const userDiscount =
                                    userDiscountByName.get(
                                      userGroupData.userGroup
                                    ) ?? 1
                                  const defaultEffective =
                                    baseRatio !== undefined
                                      ? roundRatioProduct(
                                          userDiscount,
                                          baseRatio
                                        )
                                      : undefined
                                  return (
                                    <span className='inline-flex items-center gap-1.5'>
                                      {override.ratio}
                                      {defaultEffective !== undefined &&
                                        defaultEffective !== override.ratio && (
                                          <span className='text-muted-foreground text-xs'>
                                            {userDiscount !== 1
                                              ? t(
                                                  '(instead of {{ratio}} = {{discount}} × {{base}})',
                                                  {
                                                    ratio: defaultEffective,
                                                    discount: userDiscount,
                                                    base: baseRatio,
                                                  }
                                                )
                                              : t('(instead of {{ratio}})', {
                                                  ratio: defaultEffective,
                                                })}
                                          </span>
                                        )}
                                    </span>
                                  )
                                },
                              },
                              {
                                id: 'actions',
                                header: t('Actions'),
                                className: 'text-right',
                                cellClassName: 'text-right',
                                cell: (override) => (
                                  <StaticRowActions
                                    editLabel={t('Edit')}
                                    deleteLabel={t('Delete')}
                                    menuLabel={t('Open menu')}
                                    onEdit={() =>
                                      handleOverrideEdit(
                                        userGroupData.userGroup,
                                        override
                                      )
                                    }
                                    onDelete={() =>
                                      handleOverrideDelete(
                                        userGroupData.userGroup,
                                        override.targetGroup
                                      )
                                    }
                                  />
                                ),
                              },
                            ]}
                          />
                        </div>
                      )}
                    </CollapsibleContent>
                  </div>
                </Collapsible>
              ))}
            </div>
          )}
        </div>
      </CardContent>

      {/* Add user group dialog */}
      <Dialog
        open={userGroupDialogOpen}
        onOpenChange={setUserGroupDialogOpen}
        title={t('Add user group')}
        description={t(
          'Create a new user group to configure ratio overrides for.'
        )}
        contentHeight='auto'
        bodyClassName='space-y-4'
        footer={
          <>
            <Button
              variant='outline'
              onClick={() => setUserGroupDialogOpen(false)}
            >
              {t('Cancel')}
            </Button>
            <Button onClick={handleUserGroupSave} disabled={!userGroupInput}>
              {t('Add')}
            </Button>
          </>
        }
      >
        <div className='space-y-4 py-4'>
          <div className='space-y-2'>
            <Label>{t('User group name')}</Label>
            <GroupNameSelect
              className='w-full'
              options={selectableUserGroupNames}
              value={userGroupInput}
              placeholder={t('Select a group')}
              onValueChange={setUserGroupInput}
            />
          </div>
        </div>
      </Dialog>

      <GroupOverrideDialog
        open={overrideDialogOpen}
        onOpenChange={setOverrideDialogOpen}
        onSave={handleOverrideSave}
        editData={overrideEditData}
        userGroup={overrideUserGroup}
        userDiscount={
          overrideUserGroup
            ? (userDiscountByName.get(overrideUserGroup) ?? 1)
            : 1
        }
        groupOptions={registryNames}
        baseRatioByName={baseRatioByName}
      />
    </Card>
  )
}

type GroupOverrideDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSave: (targetGroup: string, ratio: number, oldTargetGroup?: string) => void
  editData: GroupOverride | null
  userGroup: string | null
  userDiscount: number
  groupOptions: string[]
  baseRatioByName: Map<string, number>
}

function GroupOverrideDialog({
  open,
  onOpenChange,
  onSave,
  editData,
  userGroup,
  userDiscount,
  groupOptions,
  baseRatioByName,
}: GroupOverrideDialogProps) {
  const { t } = useTranslation()
  const [targetGroup, setTargetGroup] = useState<string | null>(
    open ? (editData?.targetGroup ?? null) : null
  )
  const [ratio, setRatio] = useState(
    open && editData ? String(editData.ratio) : ''
  )
  const dialogSyncKey = open
    ? `${editData?.targetGroup ?? ''}:${editData?.ratio ?? ''}`
    : 'closed'
  const [prevDialogSyncKey, setPrevDialogSyncKey] = useState(dialogSyncKey)
  if (prevDialogSyncKey !== dialogSyncKey) {
    setPrevDialogSyncKey(dialogSyncKey)
    setTargetGroup(open ? (editData?.targetGroup ?? null) : null)
    setRatio(open && editData ? String(editData.ratio) : '')
  }

  const baseRatio = targetGroup ? baseRatioByName.get(targetGroup) : undefined
  const defaultEffective =
    baseRatio !== undefined
      ? roundRatioProduct(userDiscount, baseRatio)
      : undefined
  let ratioHint: string
  if (defaultEffective !== undefined && userDiscount !== 1) {
    ratioHint = t('(instead of {{ratio}} = {{discount}} × {{base}})', {
      ratio: defaultEffective,
      discount: userDiscount,
      base: baseRatio,
    })
  } else if (defaultEffective !== undefined) {
    ratioHint = t('(instead of {{ratio}})', { ratio: defaultEffective })
  } else {
    ratioHint = t(
      'Multiplier applied when {{userGroup}} uses {{targetGroup}}',
      {
        userGroup: userGroup || t('this user group'),
        targetGroup: targetGroup || t('this token group'),
      }
    )
  }

  const handleSave = () => {
    if (!targetGroup || !ratio.trim()) return
    const parsedRatio = Number.parseFloat(ratio)
    if (Number.isNaN(parsedRatio)) return

    onSave(targetGroup, parsedRatio, editData?.targetGroup)
    setTargetGroup(null)
    setRatio('')
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={editData ? t('Edit ratio override') : t('Add ratio override')}
      description={
        userGroup
          ? t(
              'Configure a custom ratio for "{{userGroup}}" users when using a specific token group.',
              { userGroup }
            )
          : t(
              'Configure a custom ratio for when users use a specific token group.'
            )
      }
      contentHeight='auto'
      bodyClassName='space-y-4'
      footer={
        <>
          <Button variant='outline' onClick={() => onOpenChange(false)}>
            {t('Cancel')}
          </Button>
          <Button onClick={handleSave}>
            {editData ? t('Update') : t('Add')}
          </Button>
        </>
      }
    >
      <div className='space-y-4 py-4'>
        <div className='space-y-2'>
          <Label>{t('Billing group')}</Label>
          <GroupNameSelect
            className='w-full'
            options={groupOptions}
            value={targetGroup}
            placeholder={t('Select a group')}
            onValueChange={setTargetGroup}
          />
          <p className='text-muted-foreground text-xs'>
            {t('The token group that will have a custom ratio')}
          </p>
        </div>
        <div className='space-y-2'>
          <Label>{t('Ratio')}</Label>
          <Input
            value={ratio}
            onChange={(e) => {
              const val = e.target.value
              if (val === '' || !Number.isNaN(Number.parseFloat(val))) {
                setRatio(val)
              }
            }}
            placeholder={
              defaultEffective === undefined ? '0.9' : String(defaultEffective)
            }
          />
          <p className='text-muted-foreground text-xs'>{ratioHint}</p>
        </div>
      </div>
    </Dialog>
  )
}

type GroupDetailSheetProps = {
  groupName: string | null
  onOpenChange: (open: boolean) => void
  registry: RegistryEntry[]
  topupGroupRatio: string
  userUsableGroups: string
  groupGroupRatio: string
  autoGroups: string[]
  groupSpecialUsableGroup: string
}

type VisibilityRule = {
  userGroup: string
  visible: boolean
  description: string
}

function parseSpecialGroupKey(rawKey: string): {
  visible: boolean
  groupName: string
} {
  if (rawKey.startsWith('-:')) {
    return { visible: false, groupName: rawKey.slice(2) }
  }
  if (rawKey.startsWith('+:')) {
    return { visible: true, groupName: rawKey.slice(2) }
  }
  return { visible: true, groupName: rawKey }
}

function GroupDetailSheet(props: GroupDetailSheetProps) {
  const { t } = useTranslation()
  const name = props.groupName

  const detail = useMemo(() => {
    if (!name) return null

    const entry = props.registry.find((item) => item.name === name)
    const topupMap = parseRatioMap(props.topupGroupRatio)
    const usableMap = parseUsableMap(props.userUsableGroups)
    const overrideMap = parseNestedRatioMap(props.groupGroupRatio)
    const specialMap = safeJsonParse<Record<string, Record<string, string>>>(
      props.groupSpecialUsableGroup,
      { fallback: {}, silent: true }
    )

    // Overrides that apply when other user groups bill as this group
    const incomingOverrides: { userGroup: string; ratio: number }[] = []
    for (const [userGroup, overrides] of Object.entries(overrideMap)) {
      if (Object.hasOwn(overrides, name)) {
        incomingOverrides.push({ userGroup, ratio: overrides[name] })
      }
    }

    // Overrides that apply when users of this group bill as other groups
    const outgoingOverrides = Object.entries(overrideMap[name] ?? {}).map(
      ([targetGroup, ratio]) => ({ targetGroup, ratio })
    )

    // Visibility rules targeting this group
    const visibilityRules: VisibilityRule[] = []
    for (const [userGroup, inner] of Object.entries(specialMap)) {
      if (typeof inner !== 'object' || inner === null) continue
      for (const [rawKey, desc] of Object.entries(inner)) {
        const parsed = parseSpecialGroupKey(rawKey)
        if (parsed.groupName !== name) continue
        visibilityRules.push({
          userGroup,
          visible: parsed.visible,
          description: typeof desc === 'string' ? desc : '',
        })
      }
    }

    const autoIndex = props.autoGroups.indexOf(name)

    return {
      ratio: entry?.ratio,
      topupRatio: Object.hasOwn(topupMap, name) ? String(topupMap[name]) : null,
      selectable: Object.hasOwn(usableMap, name),
      description: String(usableMap[name] ?? ''),
      incomingOverrides,
      outgoingOverrides,
      visibilityRules,
      autoIndex,
    }
  }, [
    name,
    props.registry,
    props.topupGroupRatio,
    props.userUsableGroups,
    props.groupGroupRatio,
    props.autoGroups,
    props.groupSpecialUsableGroup,
  ])

  return (
    <Sheet open={name !== null} onOpenChange={props.onOpenChange}>
      <SheetContent
        side='right'
        className={sideDrawerContentClassName('sm:max-w-lg')}
      >
        <SheetHeader className={sideDrawerHeaderClassName()}>
          <SheetTitle>
            {t('Group details')}
            {name ? `: ${name}` : ''}
          </SheetTitle>
          <SheetDescription>
            {t('Everything configured for this group, in one place.')}
          </SheetDescription>
        </SheetHeader>

        {detail && (
          <div className={sideDrawerFormClassName('gap-5')}>
            <section className='space-y-2'>
              <h3 className='text-sm font-semibold'>{t('Overview')}</h3>
              <dl className='space-y-1.5 text-sm'>
                <div className='flex justify-between'>
                  <dt className='text-muted-foreground'>{t('Ratio')}</dt>
                  <dd className='font-medium'>{detail.ratio ?? '-'}</dd>
                </div>
                <div className='flex justify-between'>
                  <dt className='text-muted-foreground'>{t('Top-up ratio')}</dt>
                  <dd className='font-medium'>
                    {detail.topupRatio ?? t('Not set')}
                  </dd>
                </div>
                <div className='flex justify-between'>
                  <dt className='text-muted-foreground'>
                    {t('User selectable')}
                  </dt>
                  <dd className='font-medium'>
                    {detail.selectable ? t('Yes') : t('No')}
                  </dd>
                </div>
                {detail.selectable && detail.description && (
                  <div className='flex justify-between gap-4'>
                    <dt className='text-muted-foreground'>
                      {t('Description')}
                    </dt>
                    <dd className='text-right font-medium'>
                      {detail.description}
                    </dd>
                  </div>
                )}
                <div className='flex justify-between'>
                  <dt className='text-muted-foreground'>
                    {t('Auto group order')}
                  </dt>
                  <dd className='font-medium'>
                    {detail.autoIndex >= 0
                      ? t('Position {{position}}', {
                          position: detail.autoIndex + 1,
                        })
                      : t('Not included')}
                  </dd>
                </div>
              </dl>
            </section>

            <section className='space-y-2'>
              <h3 className='text-sm font-semibold'>
                {t('Ratio overrides when billed as this group')}
              </h3>
              {detail.incomingOverrides.length === 0 ? (
                <p className='text-muted-foreground text-sm'>{t('None')}</p>
              ) : (
                <ul className='space-y-1 text-sm'>
                  {detail.incomingOverrides.map((item) => (
                    <li
                      key={item.userGroup}
                      className='flex justify-between rounded-md border px-3 py-1.5'
                    >
                      <span>
                        {t('Users in {{group}}', { group: item.userGroup })}
                      </span>
                      <span className='font-medium'>{item.ratio}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className='space-y-2'>
              <h3 className='text-sm font-semibold'>
                {t('Ratio overrides for users of this group')}
              </h3>
              {detail.outgoingOverrides.length === 0 ? (
                <p className='text-muted-foreground text-sm'>{t('None')}</p>
              ) : (
                <ul className='space-y-1 text-sm'>
                  {detail.outgoingOverrides.map((item) => (
                    <li
                      key={item.targetGroup}
                      className='flex justify-between rounded-md border px-3 py-1.5'
                    >
                      <span>
                        {t('When billed as {{group}}', {
                          group: item.targetGroup,
                        })}
                      </span>
                      <span className='font-medium'>{item.ratio}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className='space-y-2'>
              <h3 className='text-sm font-semibold'>
                {t('Special visibility rules')}
              </h3>
              {detail.visibilityRules.length === 0 ? (
                <p className='text-muted-foreground text-sm'>{t('None')}</p>
              ) : (
                <ul className='space-y-1 text-sm'>
                  {detail.visibilityRules.map((rule) => (
                    <li
                      key={`${rule.userGroup}-${rule.visible}`}
                      className='flex items-center justify-between rounded-md border px-3 py-1.5'
                    >
                      <span>
                        {rule.visible
                          ? t('Extra visible to {{group}}', {
                              group: rule.userGroup,
                            })
                          : t('Hidden from {{group}}', {
                              group: rule.userGroup,
                            })}
                      </span>
                      <StatusBadge
                        variant={rule.visible ? 'info' : 'danger'}
                        copyable={false}
                      >
                        {rule.visible ? t('Visible') : t('Hidden')}
                      </StatusBadge>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
