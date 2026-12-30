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
import { useEffect, useMemo } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { z } from 'zod'

import {
  SideDrawerSection,
  sideDrawerContentClassName,
  sideDrawerFooterClassName,
  sideDrawerFormClassName,
  sideDrawerHeaderClassName,
} from '@/components/drawer-layout'
import { ErrorState } from '@/components/error-state'
import { JsonCodeEditor } from '@/components/json-code-editor'
import { Button } from '@/components/ui/button'
import { Combobox } from '@/components/ui/combobox'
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
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { formatLocalCurrencyAmount } from '@/lib/currency'
import { formatNumber } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import {
  checkClusterNameAvailability,
  createDeployment,
  estimatePrice,
  getAvailableReplicas,
  getHardwareTypes,
} from '../../api'
import { deploymentsQueryKeys } from '../../lib'

const BUILTIN_IMAGE = 'ollama/ollama:latest'
const DEFAULT_TRAFFIC_PORT = 11434

const schema = z.object({
  resource_private_name: z.string().min(1),
  image_url: z.string().min(1),
  traffic_port: z.coerce.number().int().min(1).max(65535),
  hardware_id: z.string().min(1),
  gpus_per_container: z.coerce.number().int().min(1),
  location_ids: z.array(z.string()).length(1),
  replica_count: z.coerce.number().int().min(1),
  duration_hours: z.coerce.number().int().min(1),
  // Advanced
  env_json: z.string().optional(),
  secret_env_json: z.string().optional(),
  entrypoint: z.string().optional(),
  args: z.string().optional(),
  registry_username: z.string().optional(),
  registry_secret: z.string().optional(),
  currency: z.string().optional(),
})

// NOTE: react-hook-form resolver uses the schema input type (coerce input is unknown)
type FormValues = z.input<typeof schema>

function toNumber(value: unknown, fallback: number) {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : fallback
}

export function CreateDeploymentDrawer({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      resource_private_name: '',
      image_url: BUILTIN_IMAGE,
      traffic_port: DEFAULT_TRAFFIC_PORT,
      hardware_id: '',
      gpus_per_container: 1,
      location_ids: [],
      replica_count: 1,
      duration_hours: 1,
      env_json: '',
      secret_env_json: '',
      entrypoint: '',
      args: '',
      registry_username: '',
      registry_secret: '',
      currency: 'usdc',
    },
  })

  const hardwareId = useWatch({ control: form.control, name: 'hardware_id' })
  const gpuCount = toNumber(
    useWatch({ control: form.control, name: 'gpus_per_container' }),
    1
  )
  const locationIds = useWatch({ control: form.control, name: 'location_ids' })
  const durationHours = toNumber(
    useWatch({ control: form.control, name: 'duration_hours' }),
    1
  )
  const replicaCount = toNumber(
    useWatch({ control: form.control, name: 'replica_count' }),
    1
  )
  const trafficPort = toNumber(
    useWatch({ control: form.control, name: 'traffic_port' }),
    DEFAULT_TRAFFIC_PORT
  )
  const currency = useWatch({ control: form.control, name: 'currency' })
  const resourceName = useWatch({
    control: form.control,
    name: 'resource_private_name',
  })

  const hardware = useQuery({
    queryKey: ['deployment-hardware-types'],
    queryFn: async () => requireServerSuccess(await getHardwareTypes()),
    enabled: open,
    refetchOnMount: 'always',
  })

  const hardwareOptions = useMemo(() => {
    const items = hardware.data?.data?.hardware_types ?? []
    return items.map((item) => {
      const name = [item.brand_name, item.name, item.location]
        .filter(Boolean)
        .join(' ')
      return {
        value: JSON.stringify([item.id, item.location]),
        label: `${name} · ${t('Available')} ${formatNumber(
          item.available_count
        )}`,
        disabled:
          !item.available ||
          item.available_count <= 0 ||
          (typeof item.id === 'string' && item.location == null),
        item,
      }
    })
  }, [hardware.data, t])

  const selected = hardwareOptions.find(
    (option) => option.value === hardwareId && !option.disabled
  )?.item
  const validGPUCount =
    selected &&
    Number.isInteger(gpuCount) &&
    gpuCount >= (selected.min_gpus ?? 1) &&
    gpuCount <= selected.max_gpus
  const useNetworkInventory = Boolean(
    validGPUCount && selected?.location == null && !hardware.isError
  )
  const replicas = useQuery({
    queryKey: ['deployment-available-replicas', selected?.id, gpuCount],
    queryFn: async () =>
      requireServerSuccess(
        await getAvailableReplicas({
          hardware_id: String(selected?.id),
          gpu_count: gpuCount,
        })
      ),
    enabled: open && useNetworkInventory,
    refetchOnMount: 'always',
  })

  const locationOptions = useMemo(() => {
    if (!selected || !validGPUCount) return []
    // Regional offers already identify their location. Their available GPU
    // count is not a per-location replica count.
    if (selected.location != null) {
      return [
        {
          id: selected.location,
          value: String(selected.location),
          label: String(selected.location),
          available: undefined,
          disabled: false,
        },
      ]
    }
    return (replicas.data?.data?.replicas ?? []).map((item) => ({
      id: item.location_id,
      value: String(item.location_id),
      label: `${item.location_name} · ${t('Available')} ${formatNumber(
        item.available_count
      )}`,
      available: item.available_count,
      disabled: item.available_count < 1,
    }))
  }, [replicas.data, selected, validGPUCount, t])

  const location = locationOptions.find(
    (option) => option.value === locationIds[0] && !option.disabled
  )
  const insufficientReplicas =
    location?.available != null && replicaCount > location.available
  const inventoryReady = Boolean(
    selected &&
    location &&
    validGPUCount &&
    !insufficientReplicas &&
    !hardware.isError &&
    !hardware.isFetching &&
    (!useNetworkInventory || (!replicas.isError && !replicas.isFetching))
  )

  const {
    data: priceData,
    isFetching: isLoadingPrice,
    isError: priceError,
  } = useQuery({
    queryKey: [
      'deployment-price',
      hardwareId,
      gpuCount,
      durationHours,
      replicaCount,
      locationIds,
      currency,
    ],
    queryFn: async () =>
      requireServerSuccess(
        await estimatePrice({
          location_ids: location ? [location.id] : [],
          hardware_id: selected?.id ?? '',
          gpus_per_container: gpuCount,
          duration_hours: durationHours,
          replica_count: replicaCount,
          currency: currency || 'usdc',
        })
      ),
    enabled:
      open &&
      inventoryReady &&
      durationHours > 0 &&
      replicaCount > 0 &&
      locationIds.length > 0,
  })

  const { data: nameCheckData, isFetching: isCheckingName } = useQuery({
    queryKey: ['deployment-name-check', resourceName],
    queryFn: async () => {
      const name = (resourceName || '').trim()
      if (!name) return null
      return requireServerSuccess(await checkClusterNameAvailability(name))
    },
    enabled: open && Boolean(resourceName && resourceName.trim().length > 0),
    staleTime: 10_000,
  })

  const nameAvailable =
    nameCheckData?.success === true ? nameCheckData?.data?.available : undefined

  const createMutation = useMutation({
    mutationFn: async (values: FormValues) => {
      if (
        !inventoryReady ||
        !selected ||
        !location ||
        values.hardware_id !== hardwareId ||
        values.location_ids[0] !== location.value ||
        Number(values.gpus_per_container) !== gpuCount ||
        Number(values.replica_count) !== replicaCount
      ) {
        throw new Error(t('Check the selected hardware and location.'))
      }
      const env =
        values.env_json && values.env_json.trim()
          ? (JSON.parse(values.env_json) as Record<string, unknown>)
          : undefined
      const secretEnv =
        values.secret_env_json && values.secret_env_json.trim()
          ? (JSON.parse(values.secret_env_json) as Record<string, unknown>)
          : undefined

      const envVariables =
        env && typeof env === 'object' && !Array.isArray(env)
          ? (Object.fromEntries(
              Object.entries(env).map(([k, v]) => [k, String(v)])
            ) as Record<string, string>)
          : undefined

      const secretEnvVariables =
        secretEnv && typeof secretEnv === 'object' && !Array.isArray(secretEnv)
          ? (Object.fromEntries(
              Object.entries(secretEnv).map(([k, v]) => [k, String(v)])
            ) as Record<string, string>)
          : undefined

      const gpusPerContainer = Number(values.gpus_per_container)
      const durationHoursVal = Number(values.duration_hours)
      const replicaCountVal = Number(values.replica_count)

      const entrypoint = values.entrypoint
        ? values.entrypoint
            .split(' ')
            .map((x) => x.trim())
            .filter(Boolean)
        : undefined

      const args = values.args
        ? values.args
            .split(' ')
            .map((x) => x.trim())
            .filter(Boolean)
        : undefined

      const payload = {
        resource_private_name: values.resource_private_name.trim(),
        duration_hours: Number.isFinite(durationHoursVal)
          ? durationHoursVal
          : 1,
        gpus_per_container: Number.isFinite(gpusPerContainer)
          ? gpusPerContainer
          : 1,
        hardware_id: selected.id,
        location_ids: [location.id],
        container_config: {
          replica_count: Number.isFinite(replicaCountVal) ? replicaCountVal : 1,
          traffic_port: Number.isFinite(trafficPort)
            ? trafficPort
            : DEFAULT_TRAFFIC_PORT,
          ...(entrypoint?.length ? { entrypoint } : {}),
          ...(args?.length ? { args } : {}),
          ...(envVariables ? { env_variables: envVariables } : {}),
          ...(secretEnvVariables
            ? { secret_env_variables: secretEnvVariables }
            : {}),
        },
        registry_config: {
          image_url: values.image_url,
          ...(values.registry_username?.trim()
            ? { registry_username: values.registry_username.trim() }
            : {}),
          ...(values.registry_secret?.trim()
            ? { registry_secret: values.registry_secret.trim() }
            : {}),
        },
      }

      return await createDeployment(payload)
    },
    onSuccess: (data) => {
      if (data?.success) {
        toast.success(t('Deployment created successfully'))
        queryClient.invalidateQueries({
          queryKey: deploymentsQueryKeys.lists(),
        })
        queryClient.invalidateQueries({
          queryKey: ['deployment-hardware-types'],
        })
        queryClient.invalidateQueries({
          queryKey: ['deployment-available-replicas'],
        })
        onOpenChange(false)
        return
      }
      handleServerError(data, t('Failed to create deployment'))
    },
    onError: (err: Error) => {
      handleServerError(err, t('Failed to create deployment'))
    },
  })

  // Reset form when opening
  useEffect(() => {
    if (!open) return
    form.reset({
      resource_private_name: '',
      image_url: BUILTIN_IMAGE,
      traffic_port: DEFAULT_TRAFFIC_PORT,
      hardware_id: '',
      gpus_per_container: 1,
      location_ids: [],
      replica_count: 1,
      duration_hours: 1,
      env_json: '',
      secret_env_json: '',
      entrypoint: '',
      args: '',
      registry_username: '',
      registry_secret: '',
      currency: 'usdc',
    })
  }, [open, form])

  const estimatedCost = priceData?.data?.estimated_cost
  let priceLabel = t('Not available')
  if (isLoadingPrice) {
    priceLabel = t('Loading...')
  } else if (!priceError && typeof estimatedCost === 'number') {
    priceLabel = `${formatLocalCurrencyAmount(estimatedCost, {
      showSymbol: false,
      abbreviate: false,
      digitsLarge: 6,
      digitsSmall: 6,
    })} USDC`
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v)
        if (!v) {
          form.reset()
        }
      }}
    >
      <SheetContent className={sideDrawerContentClassName('sm:max-w-[600px]')}>
        <SheetHeader className={sideDrawerHeaderClassName()}>
          <SheetTitle>{t('Create deployment')}</SheetTitle>
          <SheetDescription>
            {t('Configure and deploy a new container instance.')}
          </SheetDescription>
        </SheetHeader>

        <Form {...form}>
          <form
            id='deployment-form'
            onSubmit={form.handleSubmit((values) => {
              if (!createMutation.isPending && inventoryReady) {
                createMutation.mutate(values)
              }
            })}
            className={sideDrawerFormClassName()}
          >
            {/* Basic Configuration */}
            <SideDrawerSection>
              <h3 className='text-sm font-medium'>
                {t('Basic Configuration')}
              </h3>

              <FormField
                control={form.control}
                name='resource_private_name'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Container name')}</FormLabel>
                    <FormControl>
                      <Input placeholder={t('Enter a name')} {...field} />
                    </FormControl>
                    {open && field.value?.trim() ? (
                      <div className='text-muted-foreground text-xs'>
                        {isCheckingName && t('Checking name...')}
                        {!isCheckingName &&
                          nameAvailable === true &&
                          t('Name is available')}
                        {!isCheckingName &&
                          !(nameAvailable === true) &&
                          nameAvailable === false &&
                          t('Name is not available')}
                        {!isCheckingName &&
                          !(nameAvailable === true) &&
                          !(nameAvailable === false) &&
                          ''}
                      </div>
                    ) : null}
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name='image_url'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Image')}</FormLabel>
                    <FormControl>
                      <Input {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </SideDrawerSection>

            {/* Resource Configuration */}
            <SideDrawerSection>
              <h3 className='text-sm font-medium'>
                {t('Resource Configuration')}
              </h3>

              <div className='grid gap-4 sm:grid-cols-2'>
                <FormField
                  control={form.control}
                  name='hardware_id'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Hardware type')}</FormLabel>
                      <FormControl>
                        <Combobox
                          options={hardwareOptions}
                          value={selected ? field.value : ''}
                          onValueChange={(value) => {
                            if (value === field.value) return
                            const item = hardwareOptions.find(
                              (x) => x.value === value
                            )?.item
                            field.onChange(value ?? '')
                            form.setValue(
                              'location_ids',
                              item?.location != null
                                ? [String(item.location)]
                                : []
                            )
                            if (item) {
                              form.setValue(
                                'gpus_per_container',
                                Math.max(
                                  item.min_gpus ?? 1,
                                  Math.min(gpuCount, item.max_gpus)
                                )
                              )
                            }
                          }}
                          disabled={hardware.isLoading || hardware.isError}
                          className='w-full'
                          placeholder={
                            hardware.isLoading ? t('Loading...') : t('Select')
                          }
                        />
                      </FormControl>
                      {hardware.isError && (
                        <ErrorState
                          className='min-h-0 p-2'
                          title={t('Failed to load hardware inventory.')}
                          onRetry={() => void hardware.refetch()}
                        />
                      )}
                      {hardware.isSuccess &&
                        !hardwareOptions.some((item) => !item.disabled) && (
                          <FormDescription>
                            {t('No hardware is currently available.')}
                          </FormDescription>
                        )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <FormField
                control={form.control}
                name='location_ids'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Deployment location')}</FormLabel>
                    <FormControl>
                      <Combobox
                        options={locationOptions}
                        value={location?.value ?? ''}
                        onValueChange={(id) => field.onChange(id ? [id] : [])}
                        placeholder={
                          useNetworkInventory && replicas.isLoading
                            ? t('Loading...')
                            : t('Select')
                        }
                        className='w-full'
                        disabled={
                          !validGPUCount ||
                          hardware.isError ||
                          (useNetworkInventory &&
                            (replicas.isLoading || replicas.isError))
                        }
                      />
                    </FormControl>
                    {useNetworkInventory && replicas.isError && (
                      <ErrorState
                        className='min-h-0 p-2'
                        title={t('Failed to load available replicas.')}
                        onRetry={() => void replicas.refetch()}
                      />
                    )}
                    {useNetworkInventory &&
                      replicas.isSuccess &&
                      !locationOptions.some((item) => !item.disabled) && (
                        <FormDescription>
                          {t('No replicas are available for this GPU count.')}
                        </FormDescription>
                      )}
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className='grid gap-4 sm:grid-cols-2'>
                <FormField
                  control={form.control}
                  name='gpus_per_container'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('GPU count')}</FormLabel>
                      <FormControl>
                        <Input
                          type='number'
                          value={toNumber(field.value, gpuCount)}
                          min={selected?.min_gpus ?? 1}
                          max={selected?.max_gpus}
                          onChange={(e) => {
                            field.onChange(
                              e.target.value === '' ? 0 : Number(e.target.value)
                            )
                            if (selected?.location == null) {
                              form.setValue('location_ids', [])
                            }
                          }}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name='replica_count'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Replica count')}</FormLabel>
                      <FormControl>
                        <Input
                          type='number'
                          min={1}
                          max={location?.available}
                          value={toNumber(field.value, replicaCount)}
                          onChange={(e) =>
                            field.onChange(
                              e.target.value === '' ? 0 : Number(e.target.value)
                            )
                          }
                        />
                      </FormControl>
                      <FormMessage>
                        {insufficientReplicas &&
                          t('Not enough replicas at this location.')}
                      </FormMessage>
                    </FormItem>
                  )}
                />
              </div>

              <div className='grid gap-4 sm:grid-cols-2'>
                <FormField
                  control={form.control}
                  name='duration_hours'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Duration (hours)')}</FormLabel>
                      <FormControl>
                        <Input
                          type='number'
                          value={toNumber(field.value, durationHours)}
                          onChange={(e) =>
                            field.onChange(
                              e.target.value === '' ? 0 : Number(e.target.value)
                            )
                          }
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name='traffic_port'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Port')}</FormLabel>
                      <FormControl>
                        <Input
                          type='number'
                          value={toNumber(field.value, trafficPort)}
                          onChange={(e) =>
                            field.onChange(
                              e.target.value === '' ? 0 : Number(e.target.value)
                            )
                          }
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </SideDrawerSection>

            {/* Price Estimation */}
            <SideDrawerSection>
              <h3 className='text-sm font-medium'>{t('Price estimation')}</h3>
              <p className='text-muted-foreground text-xs'>
                {t('Price estimation description')}
              </p>
              {inventoryReady && (
                <p className='text-sm' role='status'>
                  {t('Estimated cost')} {priceLabel}
                </p>
              )}

              <FormField
                control={form.control}
                name='currency'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Billing currency')}</FormLabel>
                    <Select
                      items={[
                        { value: 'usdc', label: 'USDC' },
                        { value: 'iocoin', label: 'IOCOIN' },
                      ]}
                      value={field.value || 'usdc'}
                      onValueChange={(v) => field.onChange(v)}
                    >
                      <FormControl>
                        <SelectTrigger className='w-full'>
                          <SelectValue placeholder={t('Select')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent alignItemWithTrigger={false}>
                        <SelectGroup>
                          <SelectItem value='usdc'>USDC</SelectItem>
                          <SelectItem value='iocoin'>IOCOIN</SelectItem>
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />
            </SideDrawerSection>

            {/* Advanced Configuration */}
            <SideDrawerSection>
              <h3 className='text-sm font-medium'>
                {t('Advanced Configuration')}
              </h3>
              <p className='text-muted-foreground text-xs'>
                {t('Optional settings for advanced container configuration.')}
              </p>

              <div className='flex flex-col gap-4'>
                <div className='grid gap-4 sm:grid-cols-2'>
                  <FormField
                    control={form.control}
                    name='entrypoint'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          {t('Entrypoint (space separated)')}
                        </FormLabel>
                        <FormControl>
                          <Input placeholder='bash -lc' {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name='args'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Args (space separated)')}</FormLabel>
                        <FormControl>
                          <Input placeholder='--foo bar' {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={form.control}
                  name='env_json'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Environment variables (JSON)')}</FormLabel>
                      <FormControl>
                        <JsonCodeEditor
                          value={field.value || ''}
                          onChange={field.onChange}
                          name={field.name}
                          onBlur={field.onBlur}
                          textareaRef={field.ref}
                          placeholder='{"KEY":"VALUE"}'
                          heightClassName='h-40 min-h-40 max-h-40'
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name='secret_env_json'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        {t('Secret environment variables (JSON)')}
                      </FormLabel>
                      <FormControl>
                        <JsonCodeEditor
                          value={field.value || ''}
                          onChange={field.onChange}
                          name={field.name}
                          onBlur={field.onBlur}
                          textareaRef={field.ref}
                          placeholder='{"SECRET":"VALUE"}'
                          heightClassName='h-40 min-h-40 max-h-40'
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className='grid gap-4 sm:grid-cols-2'>
                  <FormField
                    control={form.control}
                    name='registry_username'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Registry username')}</FormLabel>
                        <FormControl>
                          <Input autoComplete='off' {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name='registry_secret'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Registry secret')}</FormLabel>
                        <FormControl>
                          <Input
                            type='password'
                            autoComplete='off'
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>
            </SideDrawerSection>
          </form>
        </Form>

        <SheetFooter className={sideDrawerFooterClassName()}>
          <SheetClose render={<Button variant='outline' />}>
            {t('Cancel')}
          </SheetClose>
          <Button
            form='deployment-form'
            type='submit'
            disabled={createMutation.isPending || !inventoryReady}
          >
            {createMutation.isPending ? t('Submitting...') : t('Create')}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
