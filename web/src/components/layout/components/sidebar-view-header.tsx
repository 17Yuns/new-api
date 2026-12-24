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
import { Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { SidebarHeader, useSidebar } from '@/components/ui/sidebar'

import type { SidebarView } from '../types'

type SidebarViewHeaderProps = {
  view: SidebarView
}

/**
 * Header for a nested sidebar view (Claude Platform drill-in pattern).
 *
 * Renders a left back arrow and centered workspace title.
 */
export function SidebarViewHeader(props: SidebarViewHeaderProps) {
  const { t } = useTranslation()
  const { isMobile, setOpenMobile } = useSidebar()
  const backLabel = t(props.view.parent.label)
  const heading = t(props.view.title ?? props.view.parent.label)

  return (
    <SidebarHeader className='px-2.5 pt-2.5 pb-1'>
      <Link
        to={props.view.parent.to}
        preload={isMobile ? false : undefined}
        onClick={() => setOpenMobile(false)}
        aria-label={backLabel}
        title={backLabel}
        className='text-foreground hover:bg-sidebar-accent flex h-9 w-full items-center justify-between gap-2 rounded-lg px-2.5 transition-colors'
      >
        <ArrowLeft
          className='size-4 shrink-0 stroke-[1.75]'
          aria-hidden='true'
        />
        <span className='min-w-0 flex-1 truncate text-center text-[14px] font-medium'>
          {heading}
        </span>
        <span className='size-4 shrink-0' aria-hidden='true' />
      </Link>
    </SidebarHeader>
  )
}
