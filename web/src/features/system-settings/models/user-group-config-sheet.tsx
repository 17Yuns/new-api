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
  Palette,
  RotateCcw,
  TrendingUp,
  X,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  sideDrawerContentClassName,
  sideDrawerFormClassName,
  sideDrawerHeaderClassName,
} from '@/components/drawer-layout'
import { MultiSelect } from '@/components/multi-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  UserGroupAvatar,
  UserGroupBadge,
  UserGroupBadgeIconGlyph,
} from '@/components/user-group-badge'
import { getCurrencyDisplay, getCurrencyLabel } from '@/lib/currency'
import {
  USER_GROUP_AVATAR_MODES,
  USER_GROUP_BADGE_ICONS,
  USER_GROUP_BADGE_PRESETS,
  USER_GROUP_BADGE_STYLES,
  hasCustomBadgeVisual,
  hasPositivePromoteThreshold,
  normalizeBadgeConfig,
  normalizeGradientAngle,
  sanitizeHexColor,
  type UserGroupAutoPromoteConfig,
  type UserGroupAutoPromoteMatchMode,
  type UserGroupAvatarMode,
  type UserGroupBadgeConfig,
  type UserGroupBadgeStyle,
} from '@/lib/user-group-badge'
import { cn } from '@/lib/utils'
import { useSystemConfigStore } from '@/stores/system-config-store'

export type UserGroupConfigTab = 'badge' | 'promote'

const QUICK_ANGLES = [45, 90, 135, 180] as const

const STYLE_LABEL_KEYS: Record<UserGroupBadgeStyle, string> = {
  default: 'Default',
  solid: 'Solid',
  outline: 'Outline',
  gradient: 'Gradient',
  glow: 'Glow',
  shimmer: 'Shimmer',
}

const AVATAR_MODE_LABEL_KEYS: Record<UserGroupAvatarMode, string> = {
  none: 'Default avatar',
  ring: 'Accent ring',
  fill: 'Match badge fill',
}

type HexColorFieldProps = {
  id: string
  label: string
  value: string
  fallbackSwatch: string
  placeholder?: string
  clearable?: boolean
  onChange: (value: string) => void
}

function HexColorField(props: HexColorFieldProps) {
  const { t } = useTranslation()
  const safeSwatch = sanitizeHexColor(props.value) ?? props.fallbackSwatch

  return (
    <div className='space-y-1.5'>
      <div className='flex items-center justify-between gap-2'>
        <Label htmlFor={props.id} className='text-xs'>
          {props.label}
        </Label>
        {props.clearable && props.value && (
          <Button
            type='button'
            variant='ghost'
            size='sm'
            className='h-5 px-1.5 text-[11px]'
            onClick={() => props.onChange('')}
          >
            <X className='mr-0.5 size-3' aria-hidden='true' />
            {t('Clear')}
          </Button>
        )}
      </div>
      <div className='flex items-center gap-2'>
        <label className='border-input relative flex size-9 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-md border'>
          <span
            aria-hidden='true'
            className='size-full'
            style={{ backgroundColor: safeSwatch }}
          />
          <input
            type='color'
            value={safeSwatch.length === 7 ? safeSwatch : props.fallbackSwatch}
            aria-label={props.label}
            onChange={(event) => props.onChange(event.target.value)}
            className='absolute inset-0 cursor-pointer opacity-0'
          />
        </label>
        <Input
          id={props.id}
          value={props.value}
          placeholder={props.placeholder ?? props.fallbackSwatch}
          aria-invalid={
            props.value.trim() !== '' && !sanitizeHexColor(props.value)
          }
          onChange={(event) => props.onChange(event.target.value)}
          className='font-mono text-xs'
        />
      </div>
    </div>
  )
}

function parseNonNegativeFloat(raw: string): number {
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed <= 0) return 0
  return Math.min(parsed, 1_000_000_000)
}

function usdToDisplayInput(
  usd: number | undefined,
  factor: number,
  isTokens: boolean
): string {
  if (!usd || !Number.isFinite(usd) || usd <= 0) return '0'
  if (isTokens) return String(Math.round(usd * factor))
  return String(Number((usd * factor).toFixed(4)))
}

function displayInputToUsd(raw: string, factor: number): number {
  const parsed = parseNonNegativeFloat(raw)
  if (parsed <= 0 || factor <= 0) return 0
  const usd = parsed / factor
  return Math.min(Math.round(usd * 1e8) / 1e8, 1_000_000_000)
}

function parseNonNegativeInt(raw: string): number {
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isFinite(parsed) || parsed <= 0) return 0
  return Math.min(parsed, 1_000_000_000)
}

type UserGroupConfigSheetProps = {
  open: boolean
  tab: UserGroupConfigTab
  onTabChange: (tab: UserGroupConfigTab) => void
  onOpenChange: (open: boolean) => void
  groupName: string
  allUserGroupNames: string[]
  badge?: UserGroupBadgeConfig
  autoPromote?: UserGroupAutoPromoteConfig
  onBadgeChange: (next?: UserGroupBadgeConfig) => void
  onAutoPromoteChange: (next?: UserGroupAutoPromoteConfig) => void
}

export function UserGroupConfigSheet(props: UserGroupConfigSheetProps) {
  const { t } = useTranslation()
  const isDefaultGroup = props.groupName === 'default'
  // Subscribe to currency config changes so labels & exchange conversion stay reactive.
  const currencyConfig = useSystemConfigStore((state) => state.config.currency)
  const { config: resolvedCurrency, meta: currencyMeta } = useMemo(() => {
    void currencyConfig
    return getCurrencyDisplay()
  }, [currencyConfig])
  const currencyLabel = useMemo(() => {
    void currencyConfig
    return getCurrencyLabel()
  }, [currencyConfig])
  const isTokensMode = currencyMeta.kind === 'tokens'
  const displayFactor =
    currencyMeta.kind === 'tokens'
      ? resolvedCurrency.quotaPerUnit
      : currencyMeta.exchangeRate

  const badge: UserGroupBadgeConfig = useMemo(
    () => props.badge ?? {},
    [props.badge]
  )
  const effectiveStyle: UserGroupBadgeStyle =
    (badge.style as UserGroupBadgeStyle) || 'default'
  const effectiveAvatarMode: UserGroupAvatarMode =
    (badge.avatar_mode as UserGroupAvatarMode) || 'none'
  const effectiveAngle = normalizeGradientAngle(badge.gradient_angle)

  const autoPromote: UserGroupAutoPromoteConfig = useMemo(
    () =>
      props.autoPromote ?? {
        enabled: false,
        priority: 10,
        match_mode: 'all',
      },
    [props.autoPromote]
  )

  const syncKey = `${props.open}:${props.groupName}:${displayFactor}:${isTokensMode}`
  const [prevSyncKey, setPrevSyncKey] = useState(syncKey)
  const [spendDraft, setSpendDraft] = useState(() =>
    usdToDisplayInput(autoPromote.min_used_quota, displayFactor, isTokensMode)
  )
  const [topupDraft, setTopupDraft] = useState(() =>
    usdToDisplayInput(autoPromote.min_topup_amount, displayFactor, isTokensMode)
  )

  if (prevSyncKey !== syncKey) {
    setPrevSyncKey(syncKey)
    setSpendDraft(
      usdToDisplayInput(autoPromote.min_used_quota, displayFactor, isTokensMode)
    )
    setTopupDraft(
      usdToDisplayInput(
        autoPromote.min_topup_amount,
        displayFactor,
        isTokensMode
      )
    )
  }

  const sourceGroupOptions = useMemo(
    () =>
      props.allUserGroupNames
        .filter((name) => name.trim() !== '' && name !== props.groupName)
        .map((name) => ({ label: name, value: name })),
    [props.allUserGroupNames, props.groupName]
  )

  const updateBadge = (patch: Partial<UserGroupBadgeConfig>) => {
    const merged: UserGroupBadgeConfig = {
      ...badge,
      ...patch,
    }
    props.onBadgeChange(merged)
  }

  const applyPreset = (presetBadge: UserGroupBadgeConfig) => {
    props.onBadgeChange({
      ...presetBadge,
      ...(badge.label ? { label: badge.label } : {}),
    })
  }

  const updateStyle = (nextStyle: UserGroupBadgeStyle) => {
    if (nextStyle === 'default') {
      updateBadge({ style: '' })
      return
    }
    if (
      (nextStyle === 'gradient' || nextStyle === 'shimmer') &&
      !badge.gradient_from &&
      !badge.gradient_to
    ) {
      updateBadge({
        style: nextStyle,
        gradient_from: badge.color || '#6366f1',
        gradient_to: '#ec4899',
        gradient_angle: effectiveAngle,
      })
      return
    }
    if (nextStyle === 'solid' || nextStyle === 'outline') {
      updateBadge({
        style: nextStyle,
        color: badge.color || badge.gradient_from || '#3b82f6',
      })
      return
    }
    if (nextStyle === 'glow') {
      updateBadge({
        style: nextStyle,
        color: badge.color || badge.gradient_from || '#f59e0b',
      })
      return
    }
    updateBadge({ style: nextStyle })
  }

  const updateAutoPromote = (patch: Partial<UserGroupAutoPromoteConfig>) => {
    props.onAutoPromoteChange({
      ...autoPromote,
      ...patch,
    })
  }

  const showGradientControls =
    effectiveStyle === 'gradient' ||
    effectiveStyle === 'shimmer' ||
    effectiveStyle === 'glow'
  const showPrimaryColorControl =
    effectiveStyle === 'solid' ||
    effectiveStyle === 'outline' ||
    effectiveStyle === 'glow'
  const hasMissingThreshold =
    autoPromote.enabled && !hasPositivePromoteThreshold(autoPromote)
  const previewBadge = normalizeBadgeConfig(badge) ?? null

  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetContent
        side='right'
        className={sideDrawerContentClassName('sm:max-w-xl')}
      >
        <SheetHeader className={sideDrawerHeaderClassName()}>
          <SheetTitle className='flex items-center gap-2'>
            <span>{props.groupName || t('User group')}</span>
            <UserGroupBadge
              group={props.groupName || 'tier'}
              badge={previewBadge}
              size='sm'
            />
          </SheetTitle>
          <SheetDescription>
            {t(
              'Customize the identity badge appearance and automatic tier promotion rules for this user group.'
            )}
          </SheetDescription>
        </SheetHeader>

        <div className={sideDrawerFormClassName('gap-5')}>
          {/* Live sidebar + badge preview */}
          <div className='bg-muted/30 space-y-3 rounded-xl border p-3.5'>
            <div className='flex items-center justify-between gap-2'>
              <span className='text-muted-foreground text-xs font-medium'>
                {t('Live preview')}
              </span>
              {previewBadge && (
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  className='h-6 px-2 text-xs'
                  onClick={() => props.onBadgeChange(undefined)}
                >
                  <RotateCcw className='mr-1 size-3' aria-hidden='true' />
                  {t('Reset badge')}
                </Button>
              )}
            </div>

            <div className='grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center'>
              {/* Sidebar footer replica */}
              <div className='bg-sidebar border-sidebar-border flex items-center gap-2.5 rounded-lg border px-2.5 py-2'>
                <UserGroupAvatar
                  name='admin'
                  group={props.groupName}
                  badge={previewBadge}
                  className='size-7 shrink-0 rounded-[7px]'
                  ringClassName='rounded-[10px]'
                  gapClassName='bg-sidebar rounded-[8.5px]'
                  fallbackClassName='rounded-[7px] text-xs'
                />
                <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
                  <span className='text-foreground truncate text-[13px] leading-tight font-medium'>
                    Root User
                  </span>
                  <span className='text-muted-foreground flex min-w-0 items-center gap-1.5 text-[11px] leading-tight'>
                    <span className='shrink-0'>{t('Super Admin')}</span>
                    {hasCustomBadgeVisual(previewBadge) ? (
                      <UserGroupBadge
                        group={props.groupName || 'Tier 1'}
                        badge={previewBadge}
                        size='xs'
                      />
                    ) : (
                      <>
                        <span aria-hidden='true' className='shrink-0'>
                          ·
                        </span>
                        <span className='truncate'>
                          {props.groupName || 'default'}
                        </span>
                      </>
                    )}
                  </span>
                </span>
                <ChevronDown
                  className='text-muted-foreground size-3.5 shrink-0'
                  aria-hidden='true'
                />
              </div>

              {/* Table/Profile badge preview */}
              <div className='bg-background flex items-center justify-center rounded-lg border px-3 py-2.5'>
                <UserGroupBadge
                  group={props.groupName || 'default'}
                  badge={previewBadge}
                  size='md'
                />
              </div>
            </div>
          </div>

          <Tabs
            value={props.tab}
            onValueChange={(value) =>
              props.onTabChange(value as UserGroupConfigTab)
            }
            className='min-w-0 gap-4'
          >
            <TabsList className='grid w-full grid-cols-2'>
              <TabsTrigger value='badge' className='gap-1.5'>
                <Palette className='size-3.5' aria-hidden='true' />
                {t('Badge appearance')}
              </TabsTrigger>
              <TabsTrigger value='promote' className='gap-1.5'>
                <TrendingUp className='size-3.5' aria-hidden='true' />
                {t('Auto-promotion')}
              </TabsTrigger>
            </TabsList>

            <TabsContent value='badge' className='space-y-5'>
              {/* Curated presets */}
              <div className='space-y-2'>
                <Label className='text-xs font-medium'>
                  {t('Quick style presets')}
                </Label>
                <div className='grid grid-cols-2 gap-2'>
                  {USER_GROUP_BADGE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type='button'
                      onClick={() => applyPreset(preset.badge)}
                      className='border-border/70 bg-background hover:bg-muted/50 flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors'
                    >
                      <span className='text-muted-foreground truncate text-xs'>
                        {t(preset.labelKey)}
                      </span>
                      <UserGroupBadge
                        group={props.groupName || 'VIP'}
                        badge={{
                          ...preset.badge,
                          ...(badge.label ? { label: badge.label } : {}),
                        }}
                        size='xs'
                      />
                    </button>
                  ))}
                </div>
              </div>

              <Separator />

              {/* Custom display label */}
              <div className='space-y-1.5'>
                <Label htmlFor='user-group-badge-label' className='text-xs'>
                  {t('Display label')}
                </Label>
                <Input
                  id='user-group-badge-label'
                  maxLength={32}
                  value={badge.label ?? ''}
                  placeholder={props.groupName || t('Defaults to group name')}
                  onChange={(event) =>
                    updateBadge({ label: event.target.value })
                  }
                />
                <p className='text-muted-foreground text-xs'>
                  {t(
                    'Optional short identity label shown on the badge. Leave empty to display the group name.'
                  )}
                </p>
              </div>

              {/* Icon picker */}
              <div className='space-y-2'>
                <Label className='text-xs font-medium'>
                  {t('Badge icon')}
                </Label>
                <div className='grid grid-cols-6 gap-1.5'>
                  <button
                    type='button'
                    aria-pressed={!badge.icon}
                    onClick={() => updateBadge({ icon: '' })}
                    className={cn(
                      'flex h-9 items-center justify-center rounded-lg border text-xs transition-colors',
                      !badge.icon
                        ? 'border-primary bg-primary/10 text-primary font-medium'
                        : 'border-border/70 text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                    )}
                  >
                    {t('None')}
                  </button>
                  {USER_GROUP_BADGE_ICONS.map((iconKey) => {
                    const active = badge.icon === iconKey
                    return (
                      <button
                        key={iconKey}
                        type='button'
                        aria-label={iconKey}
                        aria-pressed={active}
                        onClick={() => updateBadge({ icon: iconKey })}
                        className={cn(
                          'flex h-9 items-center justify-center rounded-lg border transition-colors',
                          active
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border/70 text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                        )}
                      >
                        <UserGroupBadgeIconGlyph
                          icon={iconKey}
                          className='size-4'
                        />
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Style mode */}
              <div className='space-y-2'>
                <Label className='text-xs font-medium'>
                  {t('Badge style')}
                </Label>
                <div className='grid grid-cols-3 gap-1.5'>
                  {USER_GROUP_BADGE_STYLES.map((styleOption) => {
                    const active = effectiveStyle === styleOption
                    return (
                      <button
                        key={styleOption}
                        type='button'
                        aria-pressed={active}
                        onClick={() => updateStyle(styleOption)}
                        className={cn(
                          'rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors',
                          active
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border/70 text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                        )}
                      >
                        {t(STYLE_LABEL_KEYS[styleOption])}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Color controls */}
              {effectiveStyle !== 'default' && (
                <div className='space-y-4 rounded-lg border p-3.5'>
                  {showPrimaryColorControl && (
                    <HexColorField
                      id='user-group-badge-color'
                      label={
                        effectiveStyle === 'glow'
                          ? t('Glow accent color')
                          : t('Badge color')
                      }
                      value={badge.color ?? ''}
                      fallbackSwatch='#3b82f6'
                      clearable={effectiveStyle === 'glow'}
                      onChange={(value) => updateBadge({ color: value })}
                    />
                  )}

                  {showGradientControls && (
                    <>
                      <div className='grid gap-3 sm:grid-cols-3'>
                        <HexColorField
                          id='user-group-badge-from'
                          label={t('Gradient start')}
                          value={badge.gradient_from ?? ''}
                          fallbackSwatch='#6366f1'
                          clearable={effectiveStyle === 'glow'}
                          onChange={(value) =>
                            updateBadge({ gradient_from: value })
                          }
                        />
                        <HexColorField
                          id='user-group-badge-via'
                          label={t('Gradient middle')}
                          value={badge.gradient_via ?? ''}
                          fallbackSwatch='#a855f7'
                          placeholder={t('Optional')}
                          clearable
                          onChange={(value) =>
                            updateBadge({ gradient_via: value })
                          }
                        />
                        <HexColorField
                          id='user-group-badge-to'
                          label={t('Gradient end')}
                          value={badge.gradient_to ?? ''}
                          fallbackSwatch='#ec4899'
                          clearable={effectiveStyle === 'glow'}
                          onChange={(value) =>
                            updateBadge({ gradient_to: value })
                          }
                        />
                      </div>

                      <div className='space-y-2'>
                        <div className='flex items-center justify-between gap-2'>
                          <Label className='text-xs'>
                            {t('Gradient angle')} ({effectiveAngle}°)
                          </Label>
                          <div className='flex items-center gap-1'>
                            {QUICK_ANGLES.map((deg) => (
                              <Button
                                key={deg}
                                type='button'
                                variant={
                                  effectiveAngle === deg
                                    ? 'secondary'
                                    : 'ghost'
                                }
                                size='sm'
                                className='h-6 px-2 text-[11px] tabular-nums'
                                onClick={() =>
                                  updateBadge({ gradient_angle: deg })
                                }
                              >
                                {deg}°
                              </Button>
                            ))}
                          </div>
                        </div>
                        <Slider
                          min={0}
                          max={360}
                          step={5}
                          value={[effectiveAngle]}
                          onValueChange={(nextValue) => {
                            const angle = Array.isArray(nextValue)
                              ? nextValue[0]
                              : nextValue
                            updateBadge({
                              gradient_angle: normalizeGradientAngle(angle),
                            })
                          }}
                          aria-label={t('Gradient angle')}
                        />
                      </div>
                    </>
                  )}

                  <HexColorField
                    id='user-group-badge-text-color'
                    label={t('Text color')}
                    value={badge.text_color ?? ''}
                    fallbackSwatch='#ffffff'
                    placeholder={t('Auto contrast')}
                    clearable
                    onChange={(value) => updateBadge({ text_color: value })}
                  />
                </div>
              )}

              {/* Avatar linkage */}
              <div className='space-y-2'>
                <Label className='text-xs font-medium'>
                  {t('Avatar styling')}
                </Label>
                <div className='grid grid-cols-3 gap-1.5'>
                  {USER_GROUP_AVATAR_MODES.map((mode) => {
                    const active = effectiveAvatarMode === mode
                    return (
                      <button
                        key={mode}
                        type='button'
                        aria-pressed={active}
                        onClick={() =>
                          updateBadge({
                            avatar_mode: mode === 'none' ? '' : mode,
                          })
                        }
                        className={cn(
                          'rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors',
                          active
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border/70 text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                        )}
                      >
                        {t(AVATAR_MODE_LABEL_KEYS[mode])}
                      </button>
                    )
                  })}
                </div>
                <p className='text-muted-foreground text-xs'>
                  {t(
                    'Optionally highlight the user avatar with a matching ring or fill using this group style.'
                  )}
                </p>
              </div>
            </TabsContent>

            <TabsContent value='promote' className='space-y-4'>
              {isDefaultGroup ? (
                <div className='bg-muted/40 text-muted-foreground rounded-lg border p-4 text-sm leading-6'>
                  {t(
                    'The default user group is the base tier for new accounts and cannot be configured as an auto-promotion target. Configure auto-promotion rules on higher-tier groups such as vip.'
                  )}
                </div>
              ) : (
                <>
                  <div className='flex items-center justify-between gap-4 rounded-lg border p-3.5'>
                    <div className='space-y-0.5'>
                      <Label
                        htmlFor='user-group-auto-promote-enabled'
                        className='text-sm font-medium'
                      >
                        {t('Enable auto-promotion')}
                      </Label>
                      <p className='text-muted-foreground text-xs'>
                        {t(
                          'Automatically upgrade eligible users into this group once their account reaches the configured thresholds.'
                        )}
                      </p>
                    </div>
                    <Switch
                      id='user-group-auto-promote-enabled'
                      checked={autoPromote.enabled}
                      onCheckedChange={(checked) =>
                        updateAutoPromote({
                          enabled: checked,
                          priority:
                            autoPromote.priority && autoPromote.priority > 0
                              ? autoPromote.priority
                              : 10,
                          match_mode: autoPromote.match_mode || 'all',
                        })
                      }
                    />
                  </div>

                  {hasMissingThreshold && (
                    <div className='border-warning/40 bg-warning/10 text-warning flex items-start gap-2 rounded-lg border p-3 text-xs'>
                      <AlertTriangle
                        className='mt-0.5 size-4 shrink-0'
                        aria-hidden='true'
                      />
                      <span>
                        {t(
                          'Set at least one threshold greater than 0 before saving when auto-promotion is enabled.'
                        )}
                      </span>
                    </div>
                  )}

                  <div className='grid gap-4 sm:grid-cols-2'>
                    <div className='space-y-1.5'>
                      <Label
                        htmlFor='user-group-promote-priority'
                        className='text-xs'
                      >
                        {t('Tier priority')}
                      </Label>
                      <Input
                        id='user-group-promote-priority'
                        type='number'
                        min={0}
                        max={10000}
                        step={1}
                        value={autoPromote.priority ?? 0}
                        onChange={(event) =>
                          updateAutoPromote({
                            priority: Math.min(
                              10000,
                              parseNonNegativeInt(event.target.value)
                            ),
                          })
                        }
                      />
                      <p className='text-muted-foreground text-xs'>
                        {t(
                          'Higher priority wins when multiple tiers qualify. Users never auto-downgrade from a higher priority tier.'
                        )}
                      </p>
                    </div>

                    <div className='space-y-1.5'>
                      <Label className='text-xs'>
                        {t('Condition matching')}
                      </Label>
                      <div className='grid grid-cols-2 gap-1.5'>
                        {(
                          [
                            { value: 'all', label: t('All (AND)') },
                            { value: 'any', label: t('Any (OR)') },
                          ] as const
                        ).map((option) => {
                          const active =
                            (autoPromote.match_mode || 'all') === option.value
                          return (
                            <button
                              key={option.value}
                              type='button'
                              aria-pressed={active}
                              onClick={() =>
                                updateAutoPromote({
                                  match_mode:
                                    option.value as UserGroupAutoPromoteMatchMode,
                                })
                              }
                              className={cn(
                                'h-9 rounded-lg border px-2 text-xs font-medium transition-colors',
                                active
                                  ? 'border-primary bg-primary/10 text-primary'
                                  : 'border-border/70 text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                              )}
                            >
                              {option.label}
                            </button>
                          )
                        })}
                      </div>
                      <p className='text-muted-foreground text-xs'>
                        {t(
                          'Applies when more than one threshold below is greater than 0.'
                        )}
                      </p>
                    </div>
                  </div>

                  <Separator />

                  <div className='space-y-3'>
                    <div>
                      <h4 className='text-xs font-medium'>
                        {t('Promotion thresholds')}
                      </h4>
                      <p className='text-muted-foreground text-xs'>
                        {t('Leave a threshold at 0 to ignore that metric.')}
                      </p>
                    </div>

                    <div className='grid gap-3 sm:grid-cols-2'>
                      <div className='space-y-1.5'>
                        <Label
                          htmlFor='user-group-promote-spend'
                          className='text-xs'
                        >
                          {t('Minimum cumulative spend')} ({currencyLabel})
                        </Label>
                        <Input
                          id='user-group-promote-spend'
                          type='number'
                          min={0}
                          step={isTokensMode ? 1 : 'any'}
                          value={spendDraft}
                          onChange={(event) => {
                            const raw = event.target.value
                            setSpendDraft(raw)
                            updateAutoPromote({
                              min_used_quota: displayInputToUsd(
                                raw,
                                displayFactor
                              ),
                            })
                          }}
                        />
                      </div>

                      <div className='space-y-1.5'>
                        <Label
                          htmlFor='user-group-promote-topup'
                          className='text-xs'
                        >
                          {t('Minimum cumulative top-up')} ({currencyLabel})
                        </Label>
                        <Input
                          id='user-group-promote-topup'
                          type='number'
                          min={0}
                          step={isTokensMode ? 1 : 'any'}
                          value={topupDraft}
                          onChange={(event) => {
                            const raw = event.target.value
                            setTopupDraft(raw)
                            updateAutoPromote({
                              min_topup_amount: displayInputToUsd(
                                raw,
                                displayFactor
                              ),
                            })
                          }}
                        />
                      </div>

                      <div className='space-y-1.5'>
                        <Label
                          htmlFor='user-group-promote-requests'
                          className='text-xs'
                        >
                          {t('Minimum total requests')}
                        </Label>
                        <Input
                          id='user-group-promote-requests'
                          type='number'
                          min={0}
                          step={1}
                          value={autoPromote.min_request_count ?? 0}
                          onChange={(event) =>
                            updateAutoPromote({
                              min_request_count: parseNonNegativeInt(
                                event.target.value
                              ),
                            })
                          }
                        />
                      </div>

                      <div className='space-y-1.5'>
                        <Label
                          htmlFor='user-group-promote-aff'
                          className='text-xs'
                        >
                          {t('Minimum invited users')}
                        </Label>
                        <Input
                          id='user-group-promote-aff'
                          type='number'
                          min={0}
                          step={1}
                          value={autoPromote.min_aff_count ?? 0}
                          onChange={(event) =>
                            updateAutoPromote({
                              min_aff_count: parseNonNegativeInt(
                                event.target.value
                              ),
                            })
                          }
                        />
                      </div>
                    </div>
                  </div>

                  <Separator />

                  <div className='space-y-1.5'>
                    <Label className='text-xs'>
                      {t('Allowed source groups (optional)')}
                    </Label>
                    <MultiSelect
                      options={sourceGroupOptions}
                      selected={autoPromote.allowed_source_groups ?? []}
                      onChange={(values) =>
                        updateAutoPromote({
                          allowed_source_groups: values,
                        })
                      }
                      placeholder={t('Default group & lower auto-promote tiers')}
                      emptyText={t('No other user groups')}
                    />
                    <p className='text-muted-foreground text-xs'>
                      {t(
                        'Leave empty to promote from the default group and lower-priority auto-promote tiers while keeping manually assigned groups protected.'
                      )}
                    </p>
                  </div>
                </>
              )}
            </TabsContent>
          </Tabs>
        </div>
      </SheetContent>
    </Sheet>
  )
}
