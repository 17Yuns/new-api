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
import type { ColumnDef } from '@tanstack/react-table'

import type { PricingModel } from '../types'
import {
  CachedColumnHeader,
  CatalogCachedPriceCell,
  CompactPerfActionCell,
  DetailsColumnHeader,
  EndpointsBadgeCell,
  EndpointsColumnHeader,
  GroupDiscountCell,
  GroupDiscountColumnHeader,
  InputColumnHeader,
  InputPriceCell,
  ModelColumnHeader,
  ModelIdentityCell,
  OutputColumnHeader,
  OutputPriceCell,
} from './pricing-catalog-cells'

export const PRICING_CATALOG_COLUMNS: ColumnDef<PricingModel>[] = [
  {
    accessorKey: 'model_name',
    header: ModelColumnHeader,
    cell: ModelIdentityCell,
    minSize: 290,
    enableSorting: false,
  },
  {
    id: 'input_price',
    header: InputColumnHeader,
    cell: InputPriceCell,
    size: 165,
    enableSorting: false,
  },
  {
    id: 'output_price',
    header: OutputColumnHeader,
    cell: OutputPriceCell,
    size: 165,
    enableSorting: false,
  },
  {
    id: 'cached_price',
    header: CachedColumnHeader,
    cell: CatalogCachedPriceCell,
    size: 120,
    enableSorting: false,
  },
  {
    id: 'group_discount',
    header: GroupDiscountColumnHeader,
    cell: GroupDiscountCell,
    size: 185,
    enableSorting: false,
  },
  {
    accessorKey: 'supported_endpoint_types',
    header: EndpointsColumnHeader,
    cell: EndpointsBadgeCell,
    size: 140,
    enableSorting: false,
  },
  {
    id: 'details',
    header: DetailsColumnHeader,
    cell: CompactPerfActionCell,
    size: 92,
    enableSorting: false,
  },
]
