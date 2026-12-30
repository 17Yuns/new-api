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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { z } from 'zod'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { PasswordInput } from '@/components/password-input'
import { Button } from '@/components/ui/button'
import {
  Form,
  FormField,
  FormControl,
  FormItem,
  FormLabel,
  FormDescription,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { api } from '@/lib/api'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

type MonitorConfig = {
  configured: boolean
  region: 'cn' | 'global'
  interval_minutes: number
  alert_below: number | null
}
const schema = z.object({
  region: z.enum(['cn', 'global']),
  admin_key: z.string(),
  interval_minutes: z.string().regex(/^\d*$/),
  alert_below: z.string().regex(/^(\d+(\.\d+)?)?$/),
})

export function MiniMaxBalanceSettings(props: { channelId: number }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [confirm, setConfirm] = useState(false)
  const path = `/api/channel/${props.channelId}/minimax/balance`
  const config = useQuery({
    queryKey: [path],
    queryFn: async () =>
      requireServerSuccess(
        (await api.get<{ success: boolean; data: MonitorConfig }>(path)).data
      ).data,
  })
  const values = config.data
  const form = useForm({
    resolver: zodResolver(schema),
    values: {
      region: values?.region ?? 'cn',
      interval_minutes: values?.interval_minutes
        ? String(values.interval_minutes)
        : '',
      alert_below:
        values?.alert_below == null ? '' : String(values.alert_below),
      admin_key: '',
    },
  })
  const region = useWatch({ control: form.control, name: 'region' })
  const save = useMutation({
    mutationFn: async (remove: boolean) => {
      const input = form.getValues()
      const data = remove
        ? { remove: true }
        : {
            ...input,
            interval_minutes: Number(input.interval_minutes),
            alert_below:
              input.alert_below === '' ? null : Number(input.alert_below),
          }
      const response = await api.post<{
        success: boolean
        data: MonitorConfig
      }>(path, data, { skipErrorHandler: true, skipBusinessError: true })
      return requireServerSuccess(response.data).data
    },
    meta: { errorToast: false },
    onError: (error) =>
      handleServerError(error, t('Invalid MiniMax balance settings')),
    onSuccess: (saved) => {
      form.reset({
        region: saved.region,
        interval_minutes: saved.interval_minutes
          ? String(saved.interval_minutes)
          : '',
        alert_below: saved.alert_below == null ? '' : String(saved.alert_below),
        admin_key: '',
      })
      client.setQueryData([path], saved)
      setConfirm(false)
      toast.success(t('Settings saved'))
    },
  })
  if (!values) {
    return (
      <p role='status'>
        {config.isError ? t('Failed to load settings') : t('Loading...')}
      </p>
    )
  }
  const needsKey = !values.configured || region !== values.region
  return (
    <Form {...form}>
      <form
        className='grid gap-3'
        onSubmit={form.handleSubmit((input) => {
          if (needsKey && !input.admin_key.trim()) {
            form.setError(
              'admin_key',
              { message: t('Enter a MiniMax Admin Key for this region') },
              { shouldFocus: true }
            )
            return
          }
          save.mutate(false)
        })}
      >
        <FormField
          control={form.control}
          name='region'
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Region')}</FormLabel>
              <FormControl>
                <NativeSelect
                  className='w-full'
                  {...field}
                  onChange={(event) => {
                    form.setValue('admin_key', '')
                    form.clearErrors('admin_key')
                    field.onChange(event)
                  }}
                >
                  <NativeSelectOption value='cn'>
                    {t('China')} · CNY
                  </NativeSelectOption>
                  <NativeSelectOption value='global'>
                    {t('International')} · USD
                  </NativeSelectOption>
                </NativeSelect>
              </FormControl>
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name='admin_key'
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('MiniMax Admin Key')}</FormLabel>
              <FormControl>
                <PasswordInput
                  autoComplete='new-password'
                  placeholder={
                    needsKey
                      ? t('Enter a MiniMax Admin Key for this region')
                      : t('Leave blank to keep the current key')
                  }
                  {...field}
                />
              </FormControl>
              <FormMessage />
              <FormDescription>
                {t(
                  'Only sent to the official MiniMax balance API. Alerts follow administrator notification preferences.'
                )}
              </FormDescription>
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name='interval_minutes'
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Balance check interval (minutes)')}</FormLabel>
              <FormControl>
                <Input
                  type='number'
                  min='0'
                  step='1'
                  placeholder={t('Manual only')}
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name='alert_below'
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                {t('Alert below')} ({region === 'cn' ? 'CNY' : 'USD'})
              </FormLabel>
              <FormControl>
                <Input
                  type='number'
                  min='0'
                  step='any'
                  placeholder={t('Disabled')}
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className='flex flex-wrap gap-2'>
          <Button type='submit' disabled={save.isPending}>
            {t('Save balance settings')}
          </Button>
          {values.configured && (
            <Button
              type='button'
              variant='outline'
              disabled={save.isPending}
              onClick={() => setConfirm(true)}
            >
              {t('Remove Admin Key')}
            </Button>
          )}
        </div>
      </form>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('Remove Admin Key')}
        desc={t('Removing this key stops balance checks and alerts.')}
        destructive
        isLoading={save.isPending}
        handleConfirm={() => save.mutate(true)}
      />
    </Form>
  )
}
