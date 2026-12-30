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
import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, Lock, Settings2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm, useWatch, type SubmitErrorHandler } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { DateTimePicker } from '@/components/datetime-picker'
import { Dialog } from '@/components/dialog'
import { ErrorState } from '@/components/error-state'
import { MultiSelect } from '@/components/multi-select'
import { Button } from '@/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { ModelLogo } from '@/features/dashboard/components/model-logo'
import { RelatedPolicyLink } from '@/features/system-settings/request-policies/related-policy-link'
import { useStatus } from '@/hooks/use-status'
import { toIntlLocale } from '@/i18n/languages'
import { getUserGroups } from '@/lib/api'
import { getCurrencyDisplay, getCurrencyLabel } from '@/lib/currency'
import { parseQuotaFromDollars, quotaUnitsToDollars } from '@/lib/format'
import { formatGroupAccessUnmetReason } from '@/lib/group-access-rule'
import { handleServerError } from '@/lib/handle-server-error'
import {
  requireServerSuccess,
  translateServerText,
} from '@/lib/server-error-message'
import { cn } from '@/lib/utils'
import { useSystemConfigStore } from '@/stores/system-config-store'

import {
  createApiKey,
  updateApiKey,
  getApiKey,
  getTokenAutoGroups,
  getApiKeyModels,
} from '../api'
import {
  ERROR_MESSAGES,
  INLINE_KEY_QUERY_OPTIONS,
  SUCCESS_MESSAGES,
} from '../constants'
import {
  getApiKeyFormSchema,
  type ApiKeyFormValues,
  getApiKeyFormDefaultValues,
  transformFormDataToPayload,
  transformApiKeyToFormDefaults,
} from '../lib'
import { apiKeySchema, type ApiKey } from '../types'
import {
  ApiKeyGroupCombobox,
  type ApiKeyGroupOption,
} from './api-key-group-combobox'
import { useApiKeys } from './api-keys-provider'
import { AutoGroupOrderEditor } from './auto-group-order-editor'

function generateBatchKeyName(baseName: string): string {
  return `${baseName || 'default'}-${Math.random().toString(36).slice(2, 8)}`
}

function computeExpiryDate(months: number, days: number, hours: number): Date {
  const date = new Date()
  date.setMonth(date.getMonth() + months)
  date.setDate(date.getDate() + days)
  date.setHours(date.getHours() + hours)
  return date
}

type ExpiryPreset = 'never' | 'month' | 'day' | 'hour' | 'custom'

const QUICK_QUOTA_AMOUNTS = [5, 10, 50, 100] as const

type ApiKeyMutateDrawerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentRow?: ApiKey
}

export function ApiKeysMutateDrawer({
  open,
  onOpenChange,
  currentRow,
}: ApiKeyMutateDrawerProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const isUpdate = !!currentRow
  const currentRowId = currentRow?.id
  const { triggerRefresh } = useApiKeys()
  const { status, loading: statusLoading } = useStatus()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [rawQuota, setRawQuota] = useState(false)
  const [expiryPreset, setExpiryPreset] = useState<ExpiryPreset>('never')
  const initializedTargetRef = useRef<string | null>(null)
  const currency = useSystemConfigStore((state) => state.config.currency)
  const defaultUseAutoGroup = status?.default_use_auto_group === true

  const groupsQuery = useQuery({
    ...INLINE_KEY_QUERY_OPTIONS,
    queryKey: ['user-groups'],
    queryFn: async () => requireServerSuccess(await getUserGroups()),
    enabled: open,
    staleTime: 0,
  })

  const apiKeyQuery = useQuery({
    ...INLINE_KEY_QUERY_OPTIONS,
    queryKey: ['api-key', currentRowId],
    queryFn: async () => {
      const result = requireServerSuccess(await getApiKey(currentRowId ?? 0))
      const detail = apiKeySchema.safeParse(result.data)
      if (
        !result.success ||
        !detail.success ||
        detail.data.id !== currentRowId
      ) {
        throw new Error(t(ERROR_MESSAGES.LOAD_FAILED))
      }
      return detail.data
    },
    enabled: open && isUpdate && currentRowId !== undefined,
    staleTime: 0,
  })

  const autoGroupsQuery = useQuery({
    ...INLINE_KEY_QUERY_OPTIONS,
    queryKey: ['token-auto-groups'],
    queryFn: async () => {
      const result = requireServerSuccess(await getTokenAutoGroups())
      const groups = result.data?.groups
      if (
        !result.success ||
        !result.data ||
        (groups != null && !Array.isArray(groups))
      ) {
        throw new Error(t('Unable to load groups'))
      }
      return result
    },
    enabled: open,
    staleTime: 0,
  })

  const { data: groupsData } = groupsQuery
  const { data: apiKeyData } = apiKeyQuery
  const { data: autoGroupsData } = autoGroupsQuery
  const failedQuery = [
    groupsQuery,
    autoGroupsQuery,
    isUpdate && apiKeyQuery,
  ].find((query) => query && query.isError)
  const defaultGroup = groupsData?.default_group ?? 'default'
  const groups = useMemo<ApiKeyGroupOption[]>(() => {
    void currency
    return Object.entries(groupsData?.data || {})
      .filter(([, info]) => !!info)
      .map(([key, info]) => ({
        value: key,
        label: key,
        desc: info.desc ? translateServerText(t, info.desc) : undefined,
        ratio: info.ratio,
        icon: info.icon,
        locked: key !== 'auto' && Boolean(info.locked),
        lockReason:
          formatGroupAccessUnmetReason(info.access_status, locale, t) ??
          undefined,
      }))
  }, [groupsData, locale, t, currency])
  const backendHasAuto = groups.some((g) => g.value === 'auto')
  const availableAutoGroupNames = useMemo(
    () => groups.filter((group) => group.value !== 'auto').map((g) => g.value),
    [groups]
  )
  const globalAutoGroups = useMemo(() => {
    const available = new Set(availableAutoGroupNames)
    return (autoGroupsData?.data?.groups || []).filter((group) =>
      available.has(group)
    )
  }, [autoGroupsData, availableAutoGroupNames])
  const globalAutoGroupOptions = useMemo(() => {
    const groupsByValue = new Map(groups.map((group) => [group.value, group]))
    return globalAutoGroups.flatMap((group) => {
      const option = groupsByValue.get(group)
      return option ? [option] : []
    })
  }, [globalAutoGroups, groups])
  const maxAutoGroups =
    Number.isInteger(autoGroupsData?.data?.max_count) &&
    Number(autoGroupsData?.data?.max_count) > 0
      ? Number(autoGroupsData?.data?.max_count)
      : 5
  const remainingTokens = isUpdate
    ? 1
    : (autoGroupsData?.data?.remaining_tokens ?? 1000)
  const schema = useMemo(
    () => getApiKeyFormSchema(t, maxAutoGroups, remainingTokens),
    [t, maxAutoGroups, remainingTokens]
  )

  const form = useForm<ApiKeyFormValues>({
    resolver: zodResolver(schema),
    defaultValues: getApiKeyFormDefaultValues(defaultUseAutoGroup),
  })

  const formTarget =
    isUpdate && currentRow ? `update:${currentRow.id}` : 'create'
  const isFormInitialized =
    open &&
    !failedQuery &&
    Boolean(groupsData?.success && autoGroupsData?.success) &&
    !groupsQuery.isFetching &&
    !autoGroupsQuery.isFetching &&
    (isUpdate ? Boolean(apiKeyData) && !apiKeyQuery.isFetching : !statusLoading)

  // Load existing data when updating
  useEffect(() => {
    if (!open) {
      form.reset(
        getApiKeyFormDefaultValues(defaultUseAutoGroup && backendHasAuto)
      )
      initializedTargetRef.current = null
      return
    }
    if (!isFormInitialized) return
    if (initializedTargetRef.current === formTarget) return
    setRawQuota(false)
    if (isUpdate && currentRow) {
      if (apiKeyData) {
        form.reset(
          transformApiKeyToFormDefaults(
            apiKeyData,
            availableAutoGroupNames,
            maxAutoGroups
          )
        )
        initializedTargetRef.current = formTarget
      }
    } else {
      const available = groups.filter((g) => !g.locked && g.value !== 'auto')
      const inherit = globalAutoGroupOptions.some((g) => !g.locked)
      const defaults = getApiKeyFormDefaultValues(
        defaultUseAutoGroup && backendHasAuto && inherit
      )
      if (!defaults.group && !available.some((g) => g.value === defaultGroup)) {
        defaults.group =
          available.find((g) => g.value === 'default')?.value ??
          available[0]?.value ??
          ''
      }
      form.reset(defaults)
      initializedTargetRef.current = formTarget
    }
  }, [
    open,
    isUpdate,
    currentRow,
    form,
    defaultUseAutoGroup,
    backendHasAuto,
    defaultGroup,
    groups,
    globalAutoGroupOptions,
    apiKeyData,
    availableAutoGroupNames,
    maxAutoGroups,
    formTarget,
    isFormInitialized,
  ])

  const selectedGroup = useWatch({ control: form.control, name: 'group' })

  const selectedGroupOption = groups.find(
    (g) => g.value === (selectedGroup || defaultGroup)
  )
  const order = useWatch({ control: form.control, name: 'auto_groups' })
  const autoGroupsMode = useWatch({
    control: form.control,
    name: 'auto_groups_mode',
  })
  const modelGroup = selectedGroup || defaultGroup
  const modelAutoGroups =
    modelGroup === 'auto' && autoGroupsMode === 'custom' ? order : undefined
  const {
    data: modelsData,
    isError: modelsFailed,
    refetch: reloadModels,
  } = useQuery({
    ...INLINE_KEY_QUERY_OPTIONS,
    queryKey: ['api-key-models', modelGroup, modelAutoGroups],
    queryFn: () => getApiKeyModels(modelGroup, modelAutoGroups),
    enabled: isFormInitialized && advancedOpen,
    staleTime: 0,
  })
  const modelOptions = useMemo(
    () =>
      (modelsData || []).map((m) => ({
        label: m,
        value: m,
        icon: <ModelLogo modelName={m} size={16} />,
      })),
    [modelsData]
  )
  const original = isUpdate ? apiKeyData : undefined
  const unchanged = original != null && (original.group ?? '') === selectedGroup
  let blocked =
    !unchanged && (!selectedGroupOption || !!selectedGroupOption.locked)
  if (selectedGroup === 'auto' && autoGroupsMode === 'custom') {
    blocked =
      blocked ||
      order.some(
        (name) =>
          !original?.auto_groups?.includes(name) &&
          !groups.some((g) => g.value === name && !g.locked)
      )
  } else if (
    selectedGroup === 'auto' &&
    (!unchanged || original?.auto_groups?.length)
  ) {
    blocked = blocked || !globalAutoGroupOptions.some((g) => !g.locked)
  }

  const onSubmit = async (data: ApiKeyFormValues) => {
    if (!isFormInitialized || blocked) return
    setIsSubmitting(true)
    try {
      const basePayload = transformFormDataToPayload(data)

      if (isUpdate && currentRow) {
        const result = await updateApiKey({
          ...basePayload,
          id: currentRow.id,
        })
        if (result.success) {
          toast.success(t(SUCCESS_MESSAGES.API_KEY_UPDATED))
          onOpenChange(false)
          triggerRefresh()
        } else {
          handleServerError(result, t(ERROR_MESSAGES.UPDATE_FAILED))
        }
      } else {
        // Create mode - handle batch creation
        const count = data.tokenCount
        let successCount = 0

        for (let i = 0; i < count; i++) {
          const result = await createApiKey({
            ...basePayload,
            name:
              i === 0 && data.name
                ? data.name
                : generateBatchKeyName(data.name || 'default'),
          })
          if (result.success) {
            successCount++
          } else {
            handleServerError(result, t(ERROR_MESSAGES.CREATE_FAILED))
            break
          }
        }

        if (successCount > 0) {
          toast.success(
            t('Successfully created {{count}} API Key(s)', {
              count: successCount,
            })
          )
          onOpenChange(false)
          triggerRefresh()
        }
      }
    } catch (error) {
      handleServerError(error, t(ERROR_MESSAGES.UNEXPECTED))
    } finally {
      setIsSubmitting(false)
    }
  }

  const onInvalid: SubmitErrorHandler<ApiKeyFormValues> = () => {
    toast.error(t('Please fix the highlighted fields before saving'))
  }

  const handleSetExpiry = (
    preset: Exclude<ExpiryPreset, 'custom'>,
    months: number,
    days: number,
    hours: number
  ) => {
    setExpiryPreset(preset)
    if (months === 0 && days === 0 && hours === 0) {
      form.setValue('expired_time', null)
      return
    }

    form.setValue('expired_time', computeExpiryDate(months, days, hours))
  }

  const { meta: currencyMeta } = getCurrencyDisplay()
  const currencyLabel = getCurrencyLabel()
  const tokensOnly = currencyMeta.kind === 'tokens'
  const showUnits = rawQuota || tokensOnly
  const moneyLabel = t('Quota ({{currency}})', { currency: currencyLabel })
  const quotaLabel =
    rawQuota && !tokensOnly ? t('Remaining quota units') : moneyLabel
  const quotaPlaceholder = showUnits
    ? t('Enter quota in tokens')
    : t('Enter quota in {{currency}}', { currency: currencyLabel })
  const unlimitedQuota = useWatch({
    control: form.control,
    name: 'unlimited_quota',
  })
  const tokenCount = useWatch({
    control: form.control,
    name: 'tokenCount',
  })
  const expiredTimeValue = useWatch({
    control: form.control,
    name: 'expired_time',
  })
  const invalidExpiry =
    expiredTimeValue != null &&
    (!Number.isFinite(expiredTimeValue.getTime()) ||
      expiredTimeValue.getTime() < 0)
  const remainQuotaDollars = useWatch({
    control: form.control,
    name: 'remain_quota_dollars',
  })
  const selectedModelLimits = useWatch({
    control: form.control,
    name: 'model_limits',
  })
  const allowIpsValue = useWatch({
    control: form.control,
    name: 'allow_ips',
  })
  const allowUserQuotaQuery = useWatch({
    control: form.control,
    name: 'allow_user_quota_query',
  })

  let effectiveExpiryPreset: ExpiryPreset = 'never'
  if (expiredTimeValue) {
    effectiveExpiryPreset = expiryPreset === 'never' ? 'custom' : expiryPreset
  }

  const activeAdvancedCount =
    (selectedModelLimits?.length ? 1 : 0) +
    (allowIpsValue?.trim() ? 1 : 0) +
    (allowUserQuotaQuery === false ? 1 : 0)

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={isUpdate ? t('Update API Key') : t('Create API Key')}
      description={
        isUpdate
          ? t('Update the API key by providing necessary info.')
          : t('Add a new API key by providing necessary info.')
      }
      contentClassName='max-h-[88vh] gap-4 p-5 sm:max-w-[600px] sm:p-6'
      headerClassName='gap-1.5 pb-0'
      titleClassName='font-sans text-[17px] font-semibold tracking-tight'
      descriptionClassName='text-[13px] leading-relaxed'
      footerClassName='border-border/60 bg-muted/20 -mx-5 -mb-5 border-t px-5 py-3.5 sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-3.5'
      footer={
        <>
          <Button
            type='button'
            variant='outline'
            onClick={() => onOpenChange(false)}
            className='h-9 w-full px-4 text-[13px] sm:w-auto'
          >
            {t('Close')}
          </Button>
          <Button
            type='button'
            onClick={form.handleSubmit(onSubmit, onInvalid)}
            disabled={
              !isFormInitialized || isSubmitting || blocked || invalidExpiry
            }
            className='h-9 w-full px-4 text-[13px] sm:w-auto'
          >
            {isSubmitting ? t('Saving...') : t('Save changes')}
          </Button>
        </>
      }
    >
      {failedQuery && (
        <ErrorState
          className='min-h-0'
          title={
            failedQuery === apiKeyQuery
              ? t(ERROR_MESSAGES.LOAD_FAILED)
              : t('Unable to load groups')
          }
          onRetry={() => void failedQuery.refetch()}
        />
      )}
      <Form {...form}>
        <form
          id='api-key-form'
          onSubmit={form.handleSubmit(onSubmit, onInvalid)}
          hidden={Boolean(failedQuery)}
          aria-busy={!isFormInitialized && !failedQuery}
          inert={!isFormInitialized || isSubmitting ? true : undefined}
          className='flex flex-col gap-4'
        >
          {/* Name (+ compact Quantity in create mode) */}
          <div
            className={cn(
              'grid gap-3',
              !isUpdate && 'sm:grid-cols-[minmax(0,1fr)_104px] sm:items-start'
            )}
          >
            <FormField
              control={form.control}
              name='name'
              render={({ field }) => (
                <FormItem className='gap-1.5'>
                  <FormLabel className='text-[13px] font-medium'>
                    {t('Name')}
                  </FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      placeholder={t('Enter a name')}
                      className='h-10 rounded-lg text-[13.5px] shadow-none'
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {!isUpdate && (
              <FormField
                control={form.control}
                name='tokenCount'
                render={({ field }) => (
                  <FormItem className='gap-1.5'>
                    <FormLabel className='text-[13px] font-medium'>
                      {t('Quantity')}
                    </FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        type='number'
                        min='1'
                        max={remainingTokens}
                        step='1'
                        placeholder='1'
                        className='h-10 rounded-lg text-[13.5px] tabular-nums shadow-none'
                        value={Number.isFinite(field.value) ? field.value : ''}
                        onChange={(e) => field.onChange(e.target.valueAsNumber)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
          </div>
          {!isUpdate && (tokenCount ?? 1) > 1 && (
            <p className='text-muted-foreground -mt-2 text-xs'>
              {t(
                'Create multiple API keys at once (random suffix will be added to names)'
              )}
            </p>
          )}

          <FormField
            control={form.control}
            name='group'
            render={({ field }) => (
              <FormItem className='gap-1.5'>
                <FormLabel className='text-[13px] font-medium'>
                  {t('Group')}
                </FormLabel>
                <FormControl>
                  <ApiKeyGroupCombobox
                    options={groups}
                    value={field.value}
                    onValueChange={(group) => {
                      field.onChange(group)
                      if (group === 'auto') {
                        form.setValue('cross_group_retry', true, {
                          shouldDirty: true,
                        })
                        return
                      }
                      form.setValue('cross_group_retry', false, {
                        shouldDirty: true,
                      })
                    }}
                    placeholder={t('Select a group')}
                  />
                </FormControl>
                {blocked && !selectedGroupOption?.locked && (
                  <p role='alert'>{t('Select a group')}</p>
                )}
                {selectedGroupOption?.locked && (
                  <p className='border-warning/40 bg-warning/10 text-warning flex items-start gap-2 rounded-lg border px-3 py-2 text-xs'>
                    <Lock
                      className='mt-0.5 size-3.5 shrink-0'
                      aria-hidden='true'
                    />
                    <span>
                      {selectedGroupOption.lockReason && unchanged
                        ? t(
                            'This group is currently locked ({{reason}}). Existing keys keep this binding and will automatically resume once unlocked.',
                            { reason: selectedGroupOption.lockReason }
                          )
                        : t(
                            'This group is currently locked until access requirements are met.'
                          )}
                    </span>
                  </p>
                )}
                <FormMessage />
              </FormItem>
            )}
          />

          {selectedGroup === 'auto' && (
            <FormField
              control={form.control}
              name='auto_groups'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Auto group order')}</FormLabel>
                  <FormDescription>
                    {t('Choose and order the groups this API key will try.')}
                  </FormDescription>
                  <FormControl>
                    <AutoGroupOrderEditor
                      value={field.value}
                      mode={autoGroupsMode}
                      options={groups}
                      globalOptions={globalAutoGroupOptions}
                      maxCount={maxAutoGroups}
                      onChange={(value) => {
                        form.setValue('auto_groups_mode', value.mode, {
                          shouldDirty: true,
                          shouldValidate: false,
                        })
                        form.setValue(
                          'auto_groups',
                          value.groups.slice(0, maxAutoGroups),
                          {
                            shouldDirty: true,
                            shouldValidate: true,
                          }
                        )
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}

          {selectedGroup === 'auto' && (
            <FormField
              control={form.control}
              name='cross_group_retry'
              render={({ field }) => (
                <FormItem className='bg-muted/25 border-border/70 flex flex-row items-center justify-between gap-4 rounded-xl border px-3.5 py-3'>
                  <div className='flex flex-col gap-0.5'>
                    <FormLabel className='text-sm'>
                      {t('Cross-group retry')}
                    </FormLabel>
                    <FormDescription className='line-clamp-2 text-xs sm:line-clamp-none'>
                      {t(
                        'When enabled, if channels in the current group fail, it will try channels in the next group in order.'
                      )}
                      <RelatedPolicyLink section='routing' />
                    </FormDescription>
                  </div>
                  <FormControl>
                    <Switch
                      checked={!!field.value}
                      onCheckedChange={field.onChange}
                    />
                  </FormControl>
                </FormItem>
              )}
            />
          )}

          <FormField
            control={form.control}
            name='expired_time'
            render={({ field }) => {
              const presetButtons: readonly {
                id: Exclude<ExpiryPreset, 'custom'>
                label: string
                args: [number, number, number]
              }[] = [
                { id: 'never', label: t('Never'), args: [0, 0, 0] },
                { id: 'hour', label: t('1 Hour'), args: [0, 0, 1] },
                { id: 'day', label: t('1 Day'), args: [0, 1, 0] },
                { id: 'month', label: t('1 Month'), args: [1, 0, 0] },
              ]
              return (
                <FormItem className='gap-1.5'>
                  <FormLabel className='text-[13px] font-medium'>
                    {t('Expiration Time')}
                  </FormLabel>
                  <div className='flex flex-col gap-2'>
                    <div className='bg-muted/60 border-border/60 grid grid-cols-4 rounded-lg border p-0.5'>
                      {presetButtons.map((preset) => {
                        const active = effectiveExpiryPreset === preset.id
                        return (
                          <button
                            key={preset.id}
                            type='button'
                            aria-pressed={active}
                            onClick={() =>
                              handleSetExpiry(preset.id, ...preset.args)
                            }
                            className={cn(
                              'h-7.5 rounded-md px-2 text-xs font-medium transition-all',
                              active
                                ? 'bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                                : 'text-muted-foreground hover:text-foreground'
                            )}
                          >
                            {preset.label}
                          </button>
                        )
                      })}
                    </div>
                    <FormControl>
                      <DateTimePicker
                        value={
                          invalidExpiry ? undefined : (field.value ?? undefined)
                        }
                        onChange={(date) => {
                          setExpiryPreset(date ? 'custom' : 'never')
                          field.onChange(date ?? null)
                        }}
                        placeholder={
                          invalidExpiry ? t('Select date') : t('Never expires')
                        }
                        className='min-w-0 [&_button]:h-9 [&_button]:rounded-lg [&_button]:text-[13px] [&_button]:shadow-none [&_input]:h-9 [&_input]:rounded-lg [&_input]:text-[13px] [&_input]:tabular-nums [&_input]:shadow-none [&_input[type=time]]:w-28 sm:[&_input[type=time]]:w-32'
                      />
                    </FormControl>
                  </div>
                  {invalidExpiry ? (
                    <FormMessage role='alert'>
                      {t(
                        'Invalid expiration time. Choose a date or select Never.'
                      )}
                    </FormMessage>
                  ) : (
                    <FormMessage />
                  )}
                </FormItem>
              )
            }}
          />

          {/* Quota settings card */}
          <div className='bg-muted/20 border-border/70 space-y-2.5 rounded-lg border px-3 py-2.5'>
            <FormField
              control={form.control}
              name='unlimited_quota'
              render={({ field }) => (
                <FormItem className='flex flex-row items-center justify-between gap-3 space-y-0'>
                  <div className='flex flex-col gap-0.5'>
                    <FormLabel className='text-[13px] font-medium'>
                      {t('Unlimited Quota')}
                    </FormLabel>
                    <FormDescription className='text-[11.5px]'>
                      {t('Enable unlimited quota for this API key')}
                    </FormDescription>
                  </div>
                  <FormControl>
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                    />
                  </FormControl>
                </FormItem>
              )}
            />

            {!unlimitedQuota && (
              <FormField
                control={form.control}
                name='remain_quota_dollars'
                render={({ field }) => (
                  <FormItem className='border-border/60 gap-1.5 border-t pt-2.5'>
                    <div className='flex flex-wrap items-center justify-between gap-2'>
                      <FormLabel className='text-xs font-medium'>
                        {quotaLabel}
                      </FormLabel>
                      {!tokensOnly && (
                        <Button
                          type='button'
                          variant='outline'
                          size='sm'
                          onClick={() => setRawQuota((value) => !value)}
                        >
                          {rawQuota ? moneyLabel : t('Remaining quota units')}
                        </Button>
                      )}
                      {!showUnits && (
                        <div className='flex items-center gap-1'>
                          {QUICK_QUOTA_AMOUNTS.map((amount) => {
                            const active = remainQuotaDollars === amount
                            return (
                              <button
                                key={amount}
                                type='button'
                                onClick={() => field.onChange(amount)}
                                className={cn(
                                  'h-6 rounded-md border px-2 text-[11px] font-medium tabular-nums transition-colors',
                                  active
                                    ? 'border-foreground/30 bg-foreground text-background'
                                    : 'border-border/70 bg-background text-muted-foreground hover:text-foreground'
                                )}
                              >
                                {currencyMeta.symbol}
                                {amount}
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                    <FormControl>
                      <Input
                        {...field}
                        type='number'
                        min={0}
                        step={showUnits ? 1 : 'any'}
                        value={
                          showUnits && field.value != null
                            ? parseQuotaFromDollars(field.value)
                            : (field.value ?? '')
                        }
                        placeholder={quotaPlaceholder}
                        className='bg-background h-9 rounded-lg text-[13px] tabular-nums shadow-none'
                        onChange={(e) => {
                          const amount = e.target.valueAsNumber
                          if (Number.isNaN(amount)) {
                            field.onChange(undefined)
                            return
                          }
                          if (showUnits && !Number.isSafeInteger(amount)) return
                          field.onChange(
                            showUnits ? quotaUnitsToDollars(amount) : amount
                          )
                        }}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
          </div>

          {/* Collapsible Advanced Settings */}
          <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
            <div className='border-border/70 overflow-hidden rounded-lg border'>
              <CollapsibleTrigger
                render={
                  <button
                    type='button'
                    className='hover:bg-muted/35 flex w-full items-center justify-between gap-2.5 px-3 py-2.5 text-left transition-colors'
                  />
                }
              >
                <span className='flex min-w-0 items-center gap-2'>
                  <Settings2
                    className='text-muted-foreground size-3.5 shrink-0'
                    aria-hidden='true'
                  />
                  <span className='min-w-0'>
                    <span className='flex items-center gap-1.5'>
                      <span className='text-foreground text-[13px] font-medium'>
                        {t('Advanced Settings')}
                      </span>
                      {activeAdvancedCount > 0 && (
                        <span className='bg-chart-1/12 text-chart-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums'>
                          {activeAdvancedCount}
                        </span>
                      )}
                    </span>
                    <span className='text-muted-foreground block truncate text-[11.5px]'>
                      {t('Set API key access restrictions')}
                    </span>
                  </span>
                </span>
                <ChevronDown
                  className={cn(
                    'text-muted-foreground size-3.5 shrink-0 transition-transform duration-200',
                    advancedOpen && 'rotate-180'
                  )}
                  aria-hidden='true'
                />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className='border-border/60 flex flex-col gap-3.5 border-t p-3'>
                  <FormField
                    control={form.control}
                    name='model_limits'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Model Limits')}</FormLabel>
                        {modelsFailed ? (
                          <ErrorState
                            className='min-h-0'
                            title={t('Failed to load models')}
                            onRetry={() => void reloadModels()}
                          />
                        ) : (
                          <FormControl>
                            <MultiSelect
                              options={modelOptions}
                              selected={field.value}
                              onChange={field.onChange}
                              placeholder={t(
                                'Select models (empty for allow all)'
                              )}
                            />
                          </FormControl>
                        )}
                        <FormDescription className='text-xs'>
                          {t('Limit which models can be used with this key')}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name='allow_ips'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          {t('IP Whitelist (supports CIDR)')}
                        </FormLabel>
                        <FormControl>
                          <Textarea
                            {...field}
                            className='min-h-20 resize-none'
                            placeholder={t(
                              'One IP per line (empty for no restriction)'
                            )}
                            rows={3}
                          />
                        </FormControl>
                        <FormDescription className='text-xs'>
                          {t(
                            'Do not over-trust this feature. IP may be spoofed. Please use with nginx, CDN and other gateways.'
                          )}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name='allow_user_quota_query'
                    render={({ field }) => (
                      <FormItem className='bg-muted/25 border-border/70 flex flex-row items-center justify-between gap-4 rounded-lg border px-3 py-2.5'>
                        <div className='flex flex-col gap-0.5'>
                          <FormLabel className='text-sm'>
                            {t('Allow querying user quota')}
                          </FormLabel>
                          <FormDescription className='text-xs'>
                            {t(
                              "When enabled, this API key can be used to check your account's remaining and used quota."
                            )}
                          </FormDescription>
                        </div>
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                </div>
              </CollapsibleContent>
            </div>
          </Collapsible>
        </form>
      </Form>
    </Dialog>
  )
}
