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
import { AlertTriangle, RotateCcw, ShieldCheck } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  sideDrawerContentClassName,
  sideDrawerFormClassName,
  sideDrawerHeaderClassName,
} from '@/components/drawer-layout'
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
import { Switch } from '@/components/ui/switch'
import { getCurrencyDisplay, getCurrencyLabel } from '@/lib/currency'
import {
  hasPositiveAccessThreshold,
  exactInput,
  scaleGroupAmount,
  validAccessRule,
  type BalanceCompareOperator,
  type GroupAccessMatchMode,
  type GroupAccessRuleConfig,
} from '@/lib/group-access-rule'
import { cn } from '@/lib/utils'
import { useSystemConfigStore } from '@/stores/system-config-store'

function usdToDisplayInput(usd: number | undefined, factor: number, _tokens: boolean): string {
  const amount = scaleGroupAmount(usd ?? 0, factor)
  return Number.isFinite(amount) ? String(amount) : ''
}

function displayInputToUsd(raw: string, factor: number): number {
  if (raw && !exactInput(raw)) return Number.NaN
  const usd = scaleGroupAmount(Number(raw), factor, true)
  return usd === 0 && Number(raw) !== 0 ? Number.NaN : usd
}

type PricingGroupAccessRuleSheetProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  groupName: string
  rule?: GroupAccessRuleConfig
  onChange: (next?: GroupAccessRuleConfig) => void
}

export function PricingGroupAccessRuleSheet(
  props: PricingGroupAccessRuleSheetProps
) {
  const { t } = useTranslation()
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
  const displayFactor = isTokensMode
    ? resolvedCurrency.quotaPerUnit
    : currencyMeta.exchangeRate

  const rule: GroupAccessRuleConfig = props.rule ?? {
    enabled: false,
    match_mode: 'all',
    balance_operator: 'gt',
    exempt_admin: true,
  }

  const syncKey = `${props.open}:${props.groupName}:${displayFactor}:${isTokensMode}`
  const [prevSyncKey, setPrevSyncKey] = useState(syncKey)
  const [balanceDraft, setBalanceDraft] = useState(() =>
    usdToDisplayInput(rule.min_balance, displayFactor, isTokensMode)
  )
  const [spendDraft, setSpendDraft] = useState(() =>
    usdToDisplayInput(rule.min_used_quota, displayFactor, isTokensMode)
  )
  const [topupDraft, setTopupDraft] = useState(() =>
    usdToDisplayInput(rule.min_topup_amount, displayFactor, isTokensMode)
  )

  if (prevSyncKey !== syncKey) {
    setPrevSyncKey(syncKey)
    setBalanceDraft(
      usdToDisplayInput(rule.min_balance, displayFactor, isTokensMode)
    )
    setSpendDraft(
      usdToDisplayInput(rule.min_used_quota, displayFactor, isTokensMode)
    )
    setTopupDraft(
      usdToDisplayInput(rule.min_topup_amount, displayFactor, isTokensMode)
    )
  }

  const updateRule = (patch: Partial<GroupAccessRuleConfig>) => {
    props.onChange({
      ...rule,
      ...patch,
    })
  }

  const hasMissingThreshold =
    rule.enabled && !hasPositiveAccessThreshold(rule)
  const balanceOperator: BalanceCompareOperator =
    rule.balance_operator === 'gte' ? 'gte' : 'gt'
  const matchMode: GroupAccessMatchMode =
    rule.match_mode === 'any' ? 'any' : 'all'
  const exemptAdmin = rule.exempt_admin ?? true

  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetContent
        side='right'
        className={sideDrawerContentClassName('sm:max-w-xl')}
      >
        <SheetHeader className={sideDrawerHeaderClassName()}>
          <div className='flex items-center justify-between gap-2 pr-6'>
            <SheetTitle className='flex items-center gap-2'>
              <ShieldCheck
                className='text-primary size-4 shrink-0'
                aria-hidden='true'
              />
              <span>
                {t('Access rule: {{group}}', {
                  group: props.groupName || t('Unnamed group'),
                })}
              </span>
            </SheetTitle>
            {props.rule && (
              <Button
                type='button'
                variant='ghost'
                size='sm'
                className='h-7 px-2 text-xs'
                onClick={() => {
                  setBalanceDraft('0')
                  setSpendDraft('0')
                  setTopupDraft('0')
                  props.onChange(undefined)
                }}
              >
                <RotateCcw className='mr-1 size-3' aria-hidden='true' />
                {t('Clear rule')}
              </Button>
            )}
          </div>
          <SheetDescription>
            {t(
              'Automatically enable or close access to this pricing group in real time based on account eligibility.'
            )}
          </SheetDescription>
        </SheetHeader>

        <div className={sideDrawerFormClassName('gap-4')}>
          <div className='flex items-center justify-between gap-4 rounded-lg border p-3.5'>
            <div className='space-y-0.5'>
              <Label
                htmlFor='pricing-group-access-rule-enabled'
                className='text-sm font-medium'
              >
                {t('Enable access rule')}
              </Label>
              <p className='text-muted-foreground text-xs'>
                {t(
                  'Users who meet the conditions automatically unlock this group; access closes immediately if they fall below.'
                )}
              </p>
            </div>
            <Switch
              id='pricing-group-access-rule-enabled'
              checked={rule.enabled}
              onCheckedChange={(checked) =>
                updateRule({
                  enabled: checked,
                  match_mode: matchMode,
                  balance_operator: balanceOperator,
                  exempt_admin: exemptAdmin,
                })
              }
            />
          </div>

          {!hasMissingThreshold && !validAccessRule(rule) && (
            <p role='alert' className='text-destructive text-xs'>
              {t('Invalid JSON format or values out of allowed range')}
            </p>
          )}
          {hasMissingThreshold && (
            <div className='border-warning/40 bg-warning/10 text-warning flex items-start gap-2 rounded-lg border p-3 text-xs'>
              <AlertTriangle
                className='mt-0.5 size-4 shrink-0'
                aria-hidden='true'
              />
              <span>
                {t(
                  'Set at least one threshold greater than 0 before saving when the access rule is enabled.'
                )}
              </span>
            </div>
          )}

          <div className='space-y-3 rounded-lg border p-3.5'>
            <div>
              <h4 className='text-xs font-medium'>
                {t('Account balance requirement')}
              </h4>
              <p className='text-muted-foreground text-xs'>
                {t(
                  'Evaluated dynamically against current balance. Set to 0 to disable balance gating.'
                )}
              </p>
            </div>
            <div className='grid gap-3 sm:grid-cols-2'>
              <div className='space-y-1.5'>
                <Label
                  htmlFor='pricing-group-access-balance'
                  className='text-xs'
                >
                  {t('Minimum balance')} ({currencyLabel})
                </Label>
                <Input
                  id='pricing-group-access-balance'
                  type='number'
                  min={0}
                  step={isTokensMode ? 1 : 'any'}
                  value={balanceDraft}
                  onChange={(event) => {
                    const raw = event.target.value
                    setBalanceDraft(raw)
                    updateRule({
                      min_balance: displayInputToUsd(raw, displayFactor),
                      balance_operator: balanceOperator,
                    })
                  }}
                />
              </div>
              <div className='space-y-1.5'>
                <Label className='text-xs'>{t('Balance comparison')}</Label>
                <div className='grid grid-cols-2 gap-1.5'>
                  {(
                    [
                      { value: 'gt', label: t('Greater than (>)') },
                      { value: 'gte', label: t('At least (>=)') },
                    ] as const
                  ).map((option) => {
                    const active = balanceOperator === option.value
                    return (
                      <Button variant='outline'
                        key={option.value}
                        type='button'
                        aria-pressed={active}
                        onClick={() =>
                          updateRule({ balance_operator: option.value })
                        }
                        className={cn(
                          'h-9 rounded-lg border px-2 text-xs font-medium transition-colors',
                          active
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border/70 text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                        )}
                      >
                        {option.label}
                      </Button>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className='space-y-1.5'>
            <Label className='text-xs'>{t('Condition matching')}</Label>
            <div className='grid grid-cols-2 gap-1.5'>
              {(
                [
                  { value: 'all', label: t('All (AND)') },
                  { value: 'any', label: t('Any (OR)') },
                ] as const
              ).map((option) => {
                const active = matchMode === option.value
                return (
                  <Button variant='outline'
                    key={option.value}
                    type='button'
                    aria-pressed={active}
                    onClick={() => updateRule({ match_mode: option.value })}
                    className={cn(
                      'h-9 rounded-lg border px-2 text-xs font-medium transition-colors',
                      active
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border/70 text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                    )}
                  >
                    {option.label}
                  </Button>
                )
              })}
            </div>
            <p className='text-muted-foreground text-xs'>
              {t(
                'Applies when more than one threshold below is greater than 0.'
              )}
            </p>
          </div>

          <Separator />

          <div className='space-y-3'>
            <div>
              <h4 className='text-xs font-medium'>
                {t('Additional account thresholds (optional)')}
              </h4>
              <p className='text-muted-foreground text-xs'>
                {t('Leave a threshold at 0 to ignore that metric.')}
              </p>
            </div>

            <div className='grid gap-3 sm:grid-cols-2'>
              <div className='space-y-1.5'>
                <Label
                  htmlFor='pricing-group-access-spend'
                  className='text-xs'
                >
                  {t('Minimum cumulative spend')} ({currencyLabel})
                </Label>
                <Input
                  id='pricing-group-access-spend'
                  type='number'
                  min={0}
                  step={isTokensMode ? 1 : 'any'}
                  value={spendDraft}
                  onChange={(event) => {
                    const raw = event.target.value
                    setSpendDraft(raw)
                    updateRule({
                      min_used_quota: displayInputToUsd(raw, displayFactor),
                    })
                  }}
                />
              </div>

              <div className='space-y-1.5'>
                <Label
                  htmlFor='pricing-group-access-topup'
                  className='text-xs'
                >
                  {t('Minimum cumulative top-up')} ({currencyLabel})
                </Label>
                <Input
                  id='pricing-group-access-topup'
                  type='number'
                  min={0}
                  step={isTokensMode ? 1 : 'any'}
                  value={topupDraft}
                  onChange={(event) => {
                    const raw = event.target.value
                    setTopupDraft(raw)
                    updateRule({
                      min_topup_amount: displayInputToUsd(raw, displayFactor),
                    })
                  }}
                />
              </div>

              <div className='space-y-1.5'>
                <Label
                  htmlFor='pricing-group-access-requests'
                  className='text-xs'
                >
                  {t('Minimum total requests')}
                </Label>
                <Input
                  id='pricing-group-access-requests'
                  type='number'
                  min={0}
                  step={1}
                  value={rule.min_request_count ?? 0}
                  onChange={(event) =>
                    updateRule({
                      min_request_count: Number(event.target.value),
                    })
                  }
                />
              </div>

              <div className='space-y-1.5'>
                <Label htmlFor='pricing-group-access-aff' className='text-xs'>
                  {t('Minimum invited users')}
                </Label>
                <Input
                  id='pricing-group-access-aff'
                  type='number'
                  min={0}
                  step={1}
                  value={rule.min_aff_count ?? 0}
                  onChange={(event) =>
                    updateRule({
                      min_aff_count: Number(event.target.value),
                    })
                  }
                />
              </div>
            </div>
          </div>

          <Separator />

          <div className='flex items-center justify-between gap-4 rounded-lg border p-3.5'>
            <div className='space-y-0.5'>
              <Label
                htmlFor='pricing-group-access-exempt-admin'
                className='text-sm font-medium'
              >
                {t('Exempt administrators')}
              </Label>
              <p className='text-muted-foreground text-xs'>
                {t(
                  'Allow admin and root accounts to use this group regardless of the thresholds above.'
                )}
              </p>
            </div>
            <Switch
              id='pricing-group-access-exempt-admin'
              checked={exemptAdmin}
              onCheckedChange={(checked) =>
                updateRule({ exempt_admin: checked })
              }
            />
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
