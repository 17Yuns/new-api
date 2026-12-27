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
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import {
  BadgeCell,
  BadgeListCell,
  DataTableColumnHeader,
} from '@/components/data-table'
import { GroupBadge } from '@/components/group-badge'
import { StatusBadge } from '@/components/status-badge'
import { getLobeIcon } from '@/lib/lobe-icon'
import { resolveModelProvider } from '@/lib/model-provider'

import { parseTags } from '../lib/filters'
import type { PricingModel } from '../types'
import { CachedPriceCell } from './cached-price-cell'
import { ModelBillingModeBadge } from './model-billing-mode-badge'
import { ModelPriceCell, type ModelPriceCellOptions } from './model-price-cell'

// ----------------------------------------------------------------------------
// Pricing Table Columns
// ----------------------------------------------------------------------------

export type PricingColumnsOptions = ModelPriceCellOptions

export function usePricingColumns(
  options: PricingColumnsOptions = {}
): ColumnDef<PricingModel>[] {
  const { t } = useTranslation()

  return [
    // Model column
    {
      accessorKey: 'model_name',
      meta: { label: t('Model') },
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t('Model')} />
      ),
      cell: ({ row }) => {
        const model = row.original
        const resolved = resolveModelProvider(model.model_name || '')
        const modelIconKey = model.icon || model.vendor_icon || resolved?.icon
        const modelIcon = modelIconKey ? getLobeIcon(modelIconKey, 16) : null

        return (
          <div className='group/model flex max-w-full min-w-0 items-center gap-2.5'>
            <span className='border-border/65 bg-background flex size-7 shrink-0 items-center justify-center rounded-lg border shadow-2xs'>
              {modelIcon ?? (
                <span className='text-muted-foreground text-xs font-semibold'>
                  {model.model_name?.charAt(0).toUpperCase() || '?'}
                </span>
              )}
            </span>
            <div className='flex min-w-0 flex-1 flex-col'>
              <span className='text-foreground truncate font-mono text-[13.5px] font-medium'>
                {model.model_name}
              </span>
              {model.description && (
                <span className='text-muted-foreground max-w-[260px] truncate text-[11px]'>
                  {model.description}
                </span>
              )}
            </div>
            <span onClick={(e) => e.stopPropagation()}>
              <CopyButton
                value={model.model_name}
                tooltip={t('Copy model name')}
                className='text-muted-foreground size-6 rounded-md opacity-0 transition-opacity group-hover/model:opacity-100 focus-visible:opacity-100'
                iconClassName='size-3'
              />
            </span>
          </div>
        )
      },
      minSize: 220,
    },

    // Type column
    {
      accessorKey: 'quota_type',
      header: t('Type'),
      cell: ({ row }) => (
        <ModelBillingModeBadge model={row.original} className='-ml-1.5' />
      ),
      size: 110,
      enableSorting: false,
    },

    // Price column
    {
      accessorKey: 'price',
      meta: { label: t('Price') },
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t('Price')} />
      ),
      cell: ({ row }) => (
        <ModelPriceCell model={row.original} options={options} />
      ),
      size: 185,
      enableSorting: false,
    },

    // Cached price column
    {
      id: 'cached_price',
      header: t('Cached'),
      cell: ({ row }) => (
        <CachedPriceCell model={row.original} options={options} />
      ),
      size: 115,
      enableSorting: false,
    },

    // Vendor column
    {
      accessorKey: 'vendor_name',
      header: t('Vendor'),
      cell: ({ row }) => {
        const model = row.original
        if (!model.vendor_name) {
          return <span className='text-muted-foreground/50 text-xs'>—</span>
        }
        const vendorIcon = model.vendor_icon
          ? getLobeIcon(model.vendor_icon, 14)
          : null
        return (
          <BadgeCell className='gap-1.5'>
            {vendorIcon}
            <span className='text-foreground/85 truncate text-xs font-medium'>
              {model.vendor_name}
            </span>
          </BadgeCell>
        )
      },
      size: 135,
      enableSorting: false,
    },

    // Tags column
    {
      accessorKey: 'tags',
      header: t('Tags'),
      cell: ({ row }) => {
        const tags = parseTags(row.original.tags)
        return (
          <BadgeListCell
            items={tags.map((tag) => (
              <StatusBadge
                key={tag}
                label={tag}
                variant='neutral'
                size='sm'
                copyable={false}
                className='border-border/60 bg-muted/45 !text-foreground/80 rounded-md border px-1.5 text-[11px]'
              />
            ))}
          />
        )
      },
      size: 140,
      enableSorting: false,
    },

    // Endpoints column
    {
      accessorKey: 'supported_endpoint_types',
      header: t('Endpoints'),
      cell: ({ row }) => {
        const endpoints = row.original.supported_endpoint_types || []
        return (
          <BadgeListCell
            items={endpoints.map((ep) => (
              <StatusBadge
                key={ep}
                label={ep}
                variant='neutral'
                size='sm'
                copyable={false}
                className='border-border/60 bg-muted/45 !text-foreground/80 rounded-md border px-1.5 font-mono text-[11px]'
              />
            ))}
          />
        )
      },
      size: 135,
      enableSorting: false,
    },

    // Enable Groups column
    {
      accessorKey: 'enable_groups',
      header: t('Groups'),
      cell: ({ row }) => {
        const groups = row.original.enable_groups || []
        return (
          <BadgeListCell
            items={groups.map((group) => (
              <GroupBadge key={group} group={group} size='sm' />
            ))}
            tooltipClassName='max-w-[280px] p-2'
          />
        )
      },
      size: 135,
      enableSorting: false,
    },
  ]
}
