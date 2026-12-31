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
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useEffect, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Dialog } from '@/components/dialog'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import {
  SecureVerificationDialog,
  useSecureVerification,
} from '@/features/auth/secure-verification'
import { handleServerError } from '@/lib/handle-server-error'

import { tracePolicySchema, type TracePolicy } from '../lib/trace-policy'
import { saveTracePolicy } from './api'

export function TraceSettings(props: {
  policy: TracePolicy
  access: string
  onClose: () => void
  onExpired: () => void
}) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const { requestVerification, dialogProps } = useSecureVerification()
  const [confirm, setConfirm] = useState<TracePolicy | null>(null)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const form = useForm({
    resolver: zodResolver(tracePolicySchema),
    defaultValues: props.policy,
  })
  const [enabled, capture, redact] = useWatch({
    control: form.control,
    name: ['enabled', 'capture', 'redact'],
  })
  const save = useMutation({
    mutationFn: async (input: TracePolicy) => {
      const controller = new AbortController()
      pending.current = controller
      const proof = await requestVerification({
        scope: 'channel.trace.configure',
        context: input,
        title: t('Verify trace settings'),
        description: t('Confirm these settings for all channels.'),
      })
      if (!proof || controller.signal.aborted) return
      const policy = await saveTracePolicy(
        props.access,
        input,
        proof.proof_token,
        controller.signal
      )
      if (!controller.signal.aborted) return policy
    },
    gcTime: 0,
    retry: false,
    meta: { errorToast: false, redirectOnServerError: false },
    onSuccess: (saved) => {
      if (!saved) return
      void client.invalidateQueries({ queryKey: ['relay-traces'] })
      toast.success(t('Settings saved'))
      props.onClose()
    },
    onError: (error) => {
      if (pending.current?.signal.aborted) return
      if (
        isAxiosError(error) &&
        (error.response?.status === 401 ||
          [
            'SECURITY_PROOF_EXPIRED',
            'AUTH_INSUFFICIENT_PRIVILEGE',
            'SECURITY_ACTION_FORBIDDEN',
          ].includes(error.response?.data?.code))
      ) {
        props.onExpired()
        return
      }
      handleServerError(error)
    },
  })
  const toggles = [
    ['enabled', t('Record request traces'), false],
    ['capture', t('Capture request and response headers and bodies'), !enabled],
    ['redact', t('Redact content'), !enabled || !capture],
  ] as const
  const limits = [
    ['retention_hours', t('Retention in hours (1–720)'), 720],
    ['body_kib', t('Limit per body in KiB (1–256)'), 256],
  ] as const
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
      title={t('Trace settings')}
      description={t(
        'Settings apply to all channels. Concurrency metrics remain available when tracing is off.'
      )}
    >
      <Form {...form}>
        <form
          className='space-y-4'
          onSubmit={form.handleSubmit((input) => {
            if (input.enabled && input.capture && !input.redact) {
              setConfirm(input)
            } else save.mutate(input)
          })}
        >
          {toggles.map(([name, label, disabled]) => (
            <FormField
              key={name}
              control={form.control}
              name={name}
              render={({ field }) => (
                <FormItem className='flex items-center justify-between gap-3'>
                  <FormLabel>{label}</FormLabel>
                  <FormControl>
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      disabled={disabled || save.isPending}
                    />
                  </FormControl>
                </FormItem>
              )}
            />
          ))}
          {props.policy.enabled &&
            props.policy.capture &&
            !props.policy.redact &&
            (!enabled || !capture || redact) && (
              <Alert>
                <AlertDescription>
                  {t(
                    'Stopping original content capture permanently hides earlier originals.'
                  )}
                </AlertDescription>
              </Alert>
            )}
          {enabled && capture && (
            <Alert variant={redact ? 'default' : 'destructive'}>
              <AlertDescription>
                {redact
                  ? t(
                      'Text values are masked. Credentials are always filtered.'
                    )
                  : t(
                      'Prompts and replies may contain private information. Recognized credentials stay filtered.'
                    )}
              </AlertDescription>
            </Alert>
          )}
          <div className='grid gap-3 sm:grid-cols-2'>
            {limits.map(([name, label, max]) => (
              <FormField
                key={name}
                control={form.control}
                name={name}
                render={({ field, fieldState }) => (
                  <FormItem>
                    <FormLabel>{label}</FormLabel>
                    <FormControl>
                      <Input
                        type='number'
                        min={1}
                        max={max}
                        step={1}
                        required
                        {...field}
                        value={Number.isNaN(field.value) ? '' : field.value}
                        onChange={(e) => field.onChange(e.target.valueAsNumber)}
                        disabled={save.isPending}
                      />
                    </FormControl>
                    {fieldState.error && (
                      <p role='alert' className='text-destructive text-xs'>
                        {t('Invalid parameters')}
                      </p>
                    )}
                  </FormItem>
                )}
              />
            ))}
          </div>
          <div className='flex justify-end gap-2'>
            <Button type='button' variant='outline' onClick={props.onClose}>
              {t('Cancel')}
            </Button>
            <Button
              type='submit'
              disabled={!form.formState.isDirty || save.isPending}
            >
              {t('Save changes')}
            </Button>
          </div>
        </form>
      </Form>
      <ConfirmDialog
        open={Boolean(confirm)}
        onOpenChange={(open) => {
          if (!open) setConfirm(null)
        }}
        destructive
        title={t('Record original content?')}
        desc={t(
          'Prompts and replies may contain private information. Recognized credentials stay filtered.'
        )}
        handleConfirm={() => {
          if (confirm) save.mutate(confirm)
          setConfirm(null)
        }}
      />
      <SecureVerificationDialog {...dialogProps} />
    </Dialog>
  )
}
