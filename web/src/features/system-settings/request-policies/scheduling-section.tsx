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
import { Plus, Trash2 } from 'lucide-react'
import { nanoid } from 'nanoid'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { z } from 'zod'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { MultiSelect } from '@/components/multi-select'
import { Button } from '@/components/ui/button'
import { ComboboxInput } from '@/components/ui/combobox-input'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { getAllModels, getGroups } from '@/features/channels/api'
import { parseHttpStatusCodeRules } from '@/lib/http-status-code-rules'
import { requireServerSuccess } from '@/lib/server-error-message'

import { SettingsCard } from '../components/settings-card'
import { SettingsPageFormActions } from '../components/settings-page-context'
import { getPolicyConfig } from './api'
import { policyLabel } from './policy-label'
import { useSavePolicy } from './use-save-policy'

// A symbol keeps mutable editor keys out of saved policy JSON.
const editorKey = Symbol('editorKey')
const affinity = z
  .enum(['inherit', 'prefer', 'strict', 'off'])
  .default('inherit')
const policySchema = z
  .object({
    name: z.string(),
    models: z.array(z.string()).default([]),
    overrides: z
      .array(
        z
          .object({ model: z.string(), group: z.string() })
          .transform((value) => ({ ...value, [editorKey]: nanoid() }))
      )
      .default([]),
    attempts: z.number().int().positive(),
    same_channel_retries: z.number().int().nonnegative().default(0),
    switch_codes: z.string().default(''),
    cache_affinity: affinity,
    session_affinity: affinity,
    ttl_seconds: z.number().int().nonnegative().default(0),
    heartbeat: z
      .enum(['inherit', 'off', 'immediate', 'delayed'])
      .default('inherit'),
    delay_seconds: z.number().int().nonnegative().default(0),
    interval_seconds: z.number().int().nonnegative().default(0),
    usage: z.enum(['include', 'omit', 'upstream']).default('include'),
  })
  .passthrough()
  .transform((value) => ({ ...value, [editorKey]: nanoid() }))
type Schedule = z.infer<typeof policySchema>

export function SchedulingSection() {
  const { t } = useTranslation()
  const config = useQuery({
    queryKey: ['request-policy'],
    queryFn: getPolicyConfig,
    staleTime: Infinity,
  })
  if (config.isPending) return <LoadingState />
  if (config.isError) {
    return (
      <ErrorState
        title={t('Failed to load settings')}
        onRetry={() => void config.refetch()}
      />
    )
  }
  const raw = config.data.options.SchedulingPolicies ?? '[]'
  let initial: Schedule[]
  try {
    initial = z.array(policySchema).parse(JSON.parse(raw))
  } catch {
    return (
      <ErrorState
        title={t('Invalid scheduling policies')}
        onRetry={() => void config.refetch()}
      />
    )
  }
  return (
    <ScheduleEditor
      key={raw}
      initial={initial}
      defaultAttempts={Number(config.data.options.RetryTimes ?? 0) + 1}
    />
  )
}

function ScheduleEditor({
  initial,
  defaultAttempts,
}: {
  initial: Schedule[]
  defaultAttempts: number
}) {
  const { t } = useTranslation()
  const save = useSavePolicy()
  const [policies, setPolicies] = useState(initial)
  const [deleting, setDeleting] = useState<number | null>(null)
  const models = useQuery({
    queryKey: ['channel_models'],
    queryFn: async () => requireServerSuccess(await getAllModels()),
  })
  const groups = useQuery({
    queryKey: ['groups'],
    queryFn: async () => requireServerSuccess(await getGroups()),
  })
  const modelOptions = (models.data?.data ?? []).map(({ id }) => ({
    label: id,
    value: id,
  }))
  const groupOptions = (groups.data?.data ?? []).filter((g) => g !== 'auto')
  const changed = JSON.stringify(policies) !== JSON.stringify(initial)
  const update = (i: number, patch: Partial<Schedule>) =>
    setPolicies((old) =>
      old.map((entry, index) => (index === i ? { ...entry, ...patch } : entry))
    )
  const submit = () => {
    if (!changed) return
    const names = new Set<string>()
    const defaults = new Set<string>()
    const bindings = new Set<string>()
    for (const policy of policies) {
      if (!policy.name.trim() || names.has(policy.name.trim())) {
        return toast.error(t('Each scheduling policy needs a unique name'))
      }
      names.add(policy.name.trim())
      if (
        !policySchema.safeParse(policy).success ||
        policy.same_channel_retries >= policy.attempts
      ) {
        return toast.error(
          t('Channel retries must be fewer than total attempts')
        )
      }
      if (!parseHttpStatusCodeRules(policy.switch_codes).ok) {
        return toast.error(
          t('Invalid status code rules: {{tokens}}', {
            tokens: policy.switch_codes,
          })
        )
      }
      if (
        (policy.heartbeat === 'delayed' && policy.delay_seconds <= 0) ||
        (['immediate', 'delayed'].includes(policy.heartbeat) &&
          policy.interval_seconds <= 0)
      ) {
        return toast.error(t('Set positive heartbeat times'))
      }
      for (const model of policy.models) {
        if (defaults.has(model)) {
          return toast.error(t('A model can have only one default policy'))
        }
        defaults.add(model)
      }
      for (const { group, model } of policy.overrides) {
        const binding = JSON.stringify([group, model.trim()])
        if (!group || !model.trim() || bindings.has(binding)) {
          return toast.error(
            t('Each pricing group and model pair needs a unique policy')
          )
        }
        bindings.add(binding)
      }
    }
    save.mutate({ SchedulingPolicies: JSON.stringify(policies) })
  }
  return (
    <div className='min-w-0 space-y-4'>
      <SettingsPageFormActions
        onSave={submit}
        isSaving={save.isPending}
        isSaveDisabled={!changed}
        onReset={() => setPolicies(initial)}
        isResetDisabled={!changed}
      />
      <p className='text-muted-foreground text-sm'>
        {t(
          'Pricing group overrides take priority over model defaults. Unassigned models keep global settings.'
        )}
      </p>
      {policies.map((p, i) => {
        const numeric = (
          key:
            | 'attempts'
            | 'same_channel_retries'
            | 'ttl_seconds'
            | 'delay_seconds'
            | 'interval_seconds',
          title: string,
          min = 0
        ) => (
          <Label className='grid min-w-0 gap-2'>
            {title}
            <Input
              aria-label={title}
              type='number'
              min={min}
              step={1}
              value={p[key]}
              onChange={(event) =>
                update(i, { [key]: Number(event.target.value) })
              }
            />
          </Label>
        )
        const choices = (
          key: 'cache_affinity' | 'session_affinity' | 'heartbeat' | 'usage',
          title: string,
          options: string[][]
        ) => (
          <Label className='grid min-w-0 gap-2'>
            {title}
            <NativeSelect
              aria-label={title}
              className='w-full'
              value={p[key]}
              onChange={(event) => update(i, { [key]: event.target.value })}
            >
              {options.map(([value, label]) => (
                <NativeSelectOption key={value} value={value}>
                  {label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Label>
        )
        const affinityModes = [
          ['inherit', t('Inherit')],
          ['off', t('Off')],
          ['prefer', policyLabel(t, 'prefer')],
          ['strict', policyLabel(t, 'strict')],
        ]
        return (
          <SettingsCard
            key={p[editorKey]}
            title={p.name || t('New scheduling policy')}
          >
            <fieldset disabled={save.isPending} className='min-w-0 space-y-4'>
              <div className='flex items-end gap-2'>
                <Label className='grid min-w-0 flex-1 gap-2'>
                  {t('Policy name')}
                  <Input
                    value={p.name}
                    onChange={(event) =>
                      update(i, { name: event.target.value })
                    }
                  />
                </Label>
                <Button
                  type='button'
                  size='icon'
                  variant='outline'
                  aria-label={t('Delete policy')}
                  onClick={() => setDeleting(i)}
                >
                  <Trash2 />
                </Button>
              </div>
              <div className='space-y-2'>
                <Label>{t('Default for models')}</Label>
                <MultiSelect
                  options={modelOptions}
                  allowCreate
                  selected={p.models}
                  onChange={(names) => update(i, { models: names })}
                  placeholder={t('Select models or add custom ones')}
                  maxVisibleChips={8}
                />
              </div>
              {p.overrides.map((binding, j) => {
                const edit = (patch: Partial<typeof binding>) =>
                  update(i, {
                    overrides: p.overrides.map((b, n) =>
                      j === n ? { ...b, ...patch } : b
                    ),
                  })
                return (
                  <div
                    key={binding[editorKey]}
                    className='grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]'
                  >
                    <div className='grid gap-2'>
                      <Label>{t('Model')}</Label>
                      <ComboboxInput
                        aria-label={t('Model')}
                        options={modelOptions}
                        value={binding.model}
                        allowCustomValue
                        onValueChange={(model) => edit({ model })}
                      />
                    </div>
                    <Label className='grid gap-2'>
                      {t('Pricing group')}
                      <NativeSelect
                        className='w-full'
                        value={binding.group}
                        onChange={(event) =>
                          edit({ group: event.target.value })
                        }
                      >
                        <NativeSelectOption value=''>
                          {t('Select a group')}
                        </NativeSelectOption>
                        {[...new Set([...groupOptions, binding.group])]
                          .filter(Boolean)
                          .map((group) => (
                            <NativeSelectOption key={group} value={group}>
                              {group}
                            </NativeSelectOption>
                          ))}
                      </NativeSelect>
                    </Label>
                    <Button
                      aria-label={t('Remove override')}
                      variant='ghost'
                      size='icon'
                      type='button'
                      onClick={() =>
                        update(i, {
                          overrides: p.overrides.filter((_, n) => j !== n),
                        })
                      }
                    >
                      <Trash2 />
                    </Button>
                  </div>
                )
              })}
              <Button
                variant='outline'
                type='button'
                onClick={() =>
                  update(i, {
                    overrides: [
                      ...p.overrides,
                      { model: '', group: '', [editorKey]: nanoid() },
                    ],
                  })
                }
              >
                <Plus />
                {t('Add pricing group override')}
              </Button>
              <div className='grid gap-4 border-t pt-4 sm:grid-cols-2'>
                {choices('cache_affinity', t('Cache affinity'), affinityModes)}
                {choices(
                  'session_affinity',
                  t('Channel affinity'),
                  affinityModes
                )}
                {numeric('ttl_seconds', t('Affinity duration in seconds'))}
                {choices('usage', t('Stream usage'), [
                  ['include', t('Include by default')],
                  ['omit', t('Omit by default')],
                  ['upstream', t('Follow upstream')],
                ])}
              </div>
              <p className='text-muted-foreground text-xs'>
                {t(
                  'Strict bindings take priority. At the same priority, the session wins. A successful request can bind both keys.'
                )}{' '}
                {t(
                  'Zero uses the global affinity duration. Explicit client usage preferences take priority.'
                )}
              </p>
              <div className='grid gap-4 border-t pt-4 sm:grid-cols-2'>
                {numeric('attempts', t('Total attempts'), 1)}
                {numeric(
                  'same_channel_retries',
                  t('Retries on the same channel')
                )}
                <Label className='grid gap-2'>
                  {t('Switch immediately on status codes')}
                  <Input
                    value={p.switch_codes}
                    onChange={(event) =>
                      update(i, { switch_codes: event.target.value })
                    }
                    placeholder={t('e.g. 401, 403, 429, 500-599')}
                  />
                </Label>
                {choices('heartbeat', t('Stream heartbeat'), [
                  ['inherit', t('Inherit')],
                  ['off', t('Off')],
                  ['immediate', t('Immediately')],
                  ['delayed', t('After a delay')],
                ])}
                {p.heartbeat === 'delayed' &&
                  numeric(
                    'delay_seconds',
                    t('First heartbeat delay in seconds'),
                    1
                  )}
                {['immediate', 'delayed'].includes(p.heartbeat) &&
                  numeric(
                    'interval_seconds',
                    t('Heartbeat interval in seconds'),
                    1
                  )}
              </div>
              <p className='text-muted-foreground text-xs'>
                {t(
                  'The first attempt and all retries count across groups. Heartbeats commit HTTP 200.'
                )}
              </p>
            </fieldset>
          </SettingsCard>
        )
      })}
      <Button
        type='button'
        variant='outline'
        disabled={save.isPending}
        onClick={() =>
          setPolicies((old) => [
            ...old,
            policySchema.parse({ name: '', attempts: defaultAttempts }),
          ])
        }
      >
        <Plus />
        {t('Add scheduling policy')}
      </Button>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null)
        }}
        destructive
        title={t('Delete policy')}
        desc={t(
          'Saving this change will remove this policy and its model bindings.'
        )}
        handleConfirm={() => {
          setPolicies((old) => old.filter((_, i) => i !== deleting))
          setDeleting(null)
        }}
      />
    </div>
  )
}
