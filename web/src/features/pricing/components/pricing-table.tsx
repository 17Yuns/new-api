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
import type { Row, PaginationState } from '@tanstack/react-table'
import { useState, useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import {
  DataTablePagination,
  DataTableRow,
  DataTableView,
  useDataTable,
} from '@/components/data-table'
import { getPerfMetricsSummary } from '@/features/performance-metrics/api'
import { requireServerSuccess } from '@/lib/server-error-message'

import { DEFAULT_PRICING_PAGE_SIZE, DEFAULT_TOKEN_UNIT } from '../constants'
import type { PricingModel, TokenUnit } from '../types'
import type { ModelPerfBadgeData } from './model-perf-badge'
import {
  PricingCatalogContext,
  type PricingCatalogContextValue,
} from './pricing-catalog-context'
import { PRICING_CATALOG_COLUMNS } from './pricing-columns'

export interface PricingTableProps {
  models: PricingModel[]
  isLoading?: boolean
  priceRate?: number
  usdExchangeRate?: number
  tokenUnit?: TokenUnit
  showRechargePrice?: boolean
  selectedGroup?: string
  sortBy?: string
  onSortChange?: (value: string) => void
  onModelClick?: (modelName: string) => void
}

export function PricingTable(props: PricingTableProps) {
  const { t } = useTranslation()
  const models = props.models
  const isLoading = props.isLoading ?? false
  const priceRate = props.priceRate ?? 1
  const usdExchangeRate = props.usdExchangeRate ?? 1
  const tokenUnit = props.tokenUnit ?? DEFAULT_TOKEN_UNIT
  const showRechargePrice = props.showRechargePrice ?? false
  const selectedGroup = props.selectedGroup
  const onModelClick = props.onModelClick

  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: DEFAULT_PRICING_PAGE_SIZE,
  })

  const totalPages = Math.max(1, Math.ceil(models.length / pagination.pageSize))
  const safePagination = useMemo(
    () => ({
      pageIndex: Math.min(pagination.pageIndex, totalPages - 1),
      pageSize: pagination.pageSize,
    }),
    [pagination.pageIndex, pagination.pageSize, totalPages]
  )

  const pagedModelNames = useMemo(() => {
    const start = safePagination.pageIndex * safePagination.pageSize
    return models
      .slice(start, start + safePagination.pageSize)
      .map((model) => model.model_name || '')
      .filter(Boolean)
  }, [models, safePagination.pageIndex, safePagination.pageSize])

  const perfQuery = useQuery({
    queryKey: ['perf-metrics-summary', 24, pagedModelNames],
    queryFn: async () =>
      requireServerSuccess(await getPerfMetricsSummary(24, pagedModelNames)),
    enabled: pagedModelNames.length > 0 && !isLoading,
    staleTime: 60 * 1000,
    retry: false,
  })

  const perfMap = useMemo(() => {
    const map = new Map<string, ModelPerfBadgeData>()
    for (const model of perfQuery.data?.data?.models ?? []) {
      map.set(model.model_name, {
        ...model,
        window_start: perfQuery.data?.data.window_start,
        window_end: perfQuery.data?.data.window_end,
      })
    }
    return map
  }, [perfQuery.data])

  const catalogContextValue = useMemo<PricingCatalogContextValue>(
    () => ({
      tokenUnit,
      priceRate,
      usdExchangeRate,
      showRechargePrice,
      selectedGroup,
      sortBy: props.sortBy,
      onSortChange: props.onSortChange,
      perfMap,
    }),
    [
      tokenUnit,
      priceRate,
      usdExchangeRate,
      showRechargePrice,
      selectedGroup,
      props.sortBy,
      props.onSortChange,
      perfMap,
    ]
  )

  const { table } = useDataTable({
    data: models,
    columns: PRICING_CATALOG_COLUMNS,
    pageCount: totalPages,
    pagination: safePagination,
    onPaginationChange: setPagination,
    manualPagination: false,
    withFilteredRowModel: false,
    withSortedRowModel: false,
    withFacetedRowModel: false,
  })

  const handleRowClick = useCallback(
    (model: PricingModel) => {
      onModelClick?.(model.model_name)
    },
    [onModelClick]
  )

  return (
    <PricingCatalogContext.Provider value={catalogContextValue}>
      <div className='space-y-3'>
        <DataTableView
          table={table}
          isLoading={isLoading}
          emptyTitle={t('No Models Found')}
          emptyDescription={t('No models match your current filters.')}
          skeletonKeyPrefix='pricing-skeleton'
          applyHeaderSize
          containerClassName='border-border/75 bg-card rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.03)]'
          getColumnClassName={(_columnId, kind) =>
            kind === 'header'
              ? 'bg-muted/35 text-muted-foreground h-10 text-xs font-medium whitespace-nowrap'
              : 'py-2.5 align-middle'
          }
          renderRow={(row: Row<PricingModel>) => (
            <DataTableRow
              key={row.id}
              row={row}
              className='group/row hover:bg-muted/35 cursor-pointer transition-colors'
              onClick={() => handleRowClick(row.original)}
            />
          )}
        />

        {!isLoading && models.length > 0 && (
          <DataTablePagination table={table} />
        )}
      </div>
    </PricingCatalogContext.Provider>
  )
}
