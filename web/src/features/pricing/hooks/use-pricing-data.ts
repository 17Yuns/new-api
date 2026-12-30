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
import { useMemo } from 'react'

import { useStatus } from '@/hooks/use-status'
import { requireServerSuccess } from '@/lib/server-error-message'
import { type AuthUser, useAuthStore } from '@/stores/auth-store'

import { getPricing } from '../api'

export function pricingQueryKey(user: AuthUser | null) {
  return [
    'pricing',
    user?.id ?? 'anon',
    user?.group ?? '',
    user?.quota,
    user?.used_quota,
    user?.request_count,
    user?.aff_count,
    user?.role,
  ] as const
}

export function usePricingData(enabled = true) {
  const { status } = useStatus()
  const user = useAuthStore((s) => s.auth.user)

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: pricingQueryKey(user),
    queryFn: async () => requireServerSuccess(await getPricing()),
    staleTime: 0,
    enabled,
  })

  const userGroupTopupRatio = useMemo(() => {
    const raw = data?.user_group_topup_ratio
    return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 1
  }, [data?.user_group_topup_ratio])

  // Ensure rates never reach zero to prevent division errors.
  // Recharge mode applies the user group's top-up multiplier on top of site Price.
  const basePriceRate = useMemo(
    () => Math.max((status?.price as number) ?? 1, 0.001),
    [status?.price]
  )
  const priceRate = useMemo(
    () => Math.max(basePriceRate * userGroupTopupRatio, 0.001),
    [basePriceRate, userGroupTopupRatio]
  )
  const usdExchangeRate = useMemo(
    () =>
      Math.max((status?.usd_exchange_rate as number) ?? basePriceRate, 0.001),
    [status?.usd_exchange_rate, basePriceRate]
  )

  const models = useMemo(() => {
    if (!data?.data || !data?.vendors) return []

    const vendorMap = new Map(data.vendors.map((v) => [v.id, v]))

    return data.data.map((model) => {
      const vendor = model.vendor_id
        ? vendorMap.get(model.vendor_id)
        : undefined
      return {
        ...model,
        key: model.model_name,
        vendor_name: vendor?.name,
        vendor_icon: vendor?.icon,
        vendor_description: vendor?.description,
        group_ratio: data.group_ratio,
        base_group_ratio: data.base_group_ratio,
        group_ratio_mode: data.group_ratio_mode,
        user_group: data.user_group,
        user_group_discount: data.user_group_discount,
      }
    })
  }, [data])

  return {
    models,
    vendors: data?.vendors ?? [],
    groupRatio: data?.group_ratio ?? {},
    baseGroupRatio: data?.base_group_ratio ?? {},
    groupRatioMode: data?.group_ratio_mode ?? {},
    userGroup: data?.user_group ?? '',
    userGroupDiscount: data?.user_group_discount ?? 1,
    userGroupTopupRatio,
    usableGroup: data?.usable_group ?? {},
    groupAccess: data?.group_access ?? {},
    endpointMap: data?.supported_endpoint ?? {},
    autoGroups: (data?.auto_groups ?? []).filter(
      (group) => data?.group_access?.[group]?.allowed !== false
    ),
    modelOrder: data?.model_order,
    isLoading,
    error,
    refetch,
    priceRate,
    usdExchangeRate,
  }
}
