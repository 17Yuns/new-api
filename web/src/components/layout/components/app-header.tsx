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
import { BookOpen } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { BrandMark } from '@/components/brand-mark'
import { NotificationPopover } from '@/components/notification-popover'
import { ProfileDropdown } from '@/components/profile-dropdown'
import { Search } from '@/components/search'
import { Button } from '@/components/ui/button'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { SystemUpdateAction } from '@/features/system-update/system-update-action'
import { useNotifications } from '@/hooks/use-notifications'
import { useIsSidebarModuleVisible } from '@/hooks/use-sidebar-config'
import { useStatus } from '@/hooks/use-status'
import { useSystemConfig } from '@/hooks/use-system-config'
import { DEFAULT_SYSTEM_NAME } from '@/lib/constants'
import { formatQuota } from '@/lib/format'
import { parseHeaderNavModulesFromStatus } from '@/lib/nav-modules'
import { useAuthStore } from '@/stores/auth-store'

import type { TopNavLink } from '../types'
import { Header } from './header'

const DEFAULT_DOCS_URL = 'https://docs.newapi.pro'

type AppHeaderProps = {
  navLinks?: TopNavLink[]
  showTopNav?: boolean
  leftContent?: React.ReactNode
  showSearch?: boolean
  rightContent?: React.ReactNode
  showNotifications?: boolean
  showConfigDrawer?: boolean
  showProfileDropdown?: boolean
}

export function AppHeader({
  leftContent,
  showSearch = true,
  rightContent,
  showNotifications = true,
  showProfileDropdown = true,
}: AppHeaderProps) {
  const { t } = useTranslation()
  const notifications = useNotifications()
  const { systemName, logo } = useSystemConfig()
  const { status } = useStatus()
  const user = useAuthStore((state) => state.auth.user)
  const isWalletVisible = useIsSidebarModuleVisible('/wallet')

  const brandName =
    systemName && systemName !== DEFAULT_SYSTEM_NAME
      ? systemName
      : t('PurplePolaris')
  const remainQuota = Number(user?.quota ?? 0)
  const headerModules = parseHeaderNavModulesFromStatus(
    status as Record<string, unknown> | null
  )
  const docsUrl =
    typeof status?.docs_link === 'string' && status.docs_link.trim() !== ''
      ? status.docs_link.trim()
      : DEFAULT_DOCS_URL

  return (
    <Header>
      <div className='flex min-w-0 items-center gap-2'>
        <SidebarTrigger
          variant='ghost'
          className='text-muted-foreground hover:text-foreground size-7 shrink-0 md:hidden'
        />
        <Link
          to='/'
          aria-label={t('{{brand}} Console', { brand: brandName })}
          className='text-foreground inline-flex min-w-0 items-center gap-2.5 rounded-md py-0.5 transition-opacity hover:opacity-80'
        >
          <BrandMark
            logo={logo}
            size={28}
            className='text-chart-1 size-7 shrink-0 rounded-md object-contain'
            decorative
          />
          <span className='truncate py-0.5 font-serif text-[19px] leading-[1.35] font-medium tracking-[-0.02em] sm:text-[20px]'>
            {t('{{brand}} Console', { brand: brandName })}
          </span>
        </Link>
        <SystemUpdateAction presentation='version' />
        {leftContent ? (
          <div className='ms-1 flex items-center'>{leftContent}</div>
        ) : null}
      </div>

      <div className='flex items-center justify-center'>
        {showSearch && (
          <Search
            placeholder={t('Search Console...')}
            className='w-8 flex-none sm:w-52 md:w-[320px] lg:w-[400px] [&>span]:hidden sm:[&>span]:inline'
          />
        )}
      </div>

      {rightContent ?? (
        <div className='ms-auto flex shrink-0 items-center justify-end gap-1 sm:gap-2'>
          {headerModules.docs !== false && (
            <a
              href={docsUrl}
              target='_blank'
              rel='noopener noreferrer'
              className='text-foreground/85 hover:bg-accent hover:text-foreground hidden h-8 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium transition-colors lg:inline-flex'
            >
              <BookOpen
                className='text-muted-foreground size-4 stroke-[1.6]'
                aria-hidden='true'
              />
              <span>{t('Documentation')}</span>
            </a>
          )}

          {showNotifications && (
            <NotificationPopover
              open={notifications.popoverOpen}
              onOpenChange={notifications.setPopoverOpen}
              unreadCount={notifications.unreadCount}
              activeTab={notifications.activeTab}
              onTabChange={notifications.setActiveTab}
              notice={notifications.notice}
              announcements={notifications.announcements}
              loading={notifications.loading}
            />
          )}

          {isWalletVisible && user && (
            <>
              <Link
                to='/wallet'
                aria-label={t('Credit remaining')}
                className='text-foreground/90 hover:text-foreground hidden px-1.5 font-mono text-[13px] font-medium tabular-nums transition-colors sm:inline-flex'
              >
                {formatQuota(remainQuota)}
              </Link>
              <Button
                size='sm'
                className='h-7.5 rounded-lg px-3 text-xs font-medium shadow-none'
                render={<Link to='/wallet' />}
              >
                {t('Add funds')}
              </Button>
            </>
          )}

          {showProfileDropdown && (
            <div className='md:hidden'>
              <ProfileDropdown showThemeSettings />
            </div>
          )}
        </div>
      )}
    </Header>
  )
}
