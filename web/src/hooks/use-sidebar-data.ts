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
import {
  Box,
  CreditCard,
  FileText,
  Home,
  Info,
  Key,
  LayoutGrid,
  LineChart,
  MessageSquare,
  PlugZap,
  Radio,
  ServerCog,
  Settings,
  ShieldCheck,
  Ticket,
  Trophy,
  User,
  Users,
  Wallet,
  Workflow,
} from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import type {
  NavGroup,
  NavItem,
  SidebarBadges,
  SidebarData,
} from '@/components/layout/types'
import { useIsSidebarModuleVisible } from '@/hooks/use-sidebar-config'
import { useStatus } from '@/hooks/use-status'
import { parseHeaderNavModulesFromStatus } from '@/lib/nav-modules'
import { ROLE } from '@/lib/roles'

const LOGS_ENTRY_URLS = [
  '/usage-logs/common',
  '/usage-logs/task',
  '/usage-logs/api-access',
  '/usage-logs/audit',
] as const

const LOGS_ACTIVE_URLS = [...LOGS_ENTRY_URLS, '/usage-logs/drawing'] as const

/**
 * Root navigation groups for the application sidebar.
 *
 * These are shown when the URL does not match any nested sidebar view
 * registered in `layout/lib/sidebar-view-registry.ts`.
 */
export function useSidebarData(badges: SidebarBadges = {}): SidebarData {
  const { t } = useTranslation()
  const { status } = useStatus()
  const isCommonLogsVisible = useIsSidebarModuleVisible('/usage-logs/common')
  const isTaskLogsVisible = useIsSidebarModuleVisible('/usage-logs/task')
  const isDrawingLogsVisible = useIsSidebarModuleVisible('/usage-logs/drawing')
  const isAuditLogsVisible = useIsSidebarModuleVisible('/usage-logs/audit')

  return useMemo(() => {
    let logsUrl: (typeof LOGS_ENTRY_URLS)[number] = '/usage-logs/common'
    if (isCommonLogsVisible) {
      logsUrl = '/usage-logs/common'
    } else if (isTaskLogsVisible || isDrawingLogsVisible) {
      logsUrl = '/usage-logs/task'
    } else if (isAuditLogsVisible) {
      logsUrl = '/usage-logs/audit'
    }

    const headerModules = parseHeaderNavModulesFromStatus(
      status as Record<string, unknown> | null
    )

    const platformItems: NavItem[] = []
    if (headerModules.pricing.enabled) {
      platformItems.push({
        title: t('Model Square'),
        url: '/pricing',
        icon: LayoutGrid,
      })
    }
    if (headerModules.rankings.enabled) {
      platformItems.push({
        title: t('Rankings'),
        url: '/rankings',
        icon: Trophy,
      })
    }
    if (headerModules.about !== false) {
      platformItems.push({
        title: t('About'),
        url: '/about',
        icon: Info,
      })
    }

    const navGroups: NavGroup[] = [
      {
        id: 'dashboard',
        items: [
          {
            title: t('Dashboard'),
            url: '/dashboard/overview',
            icon: Home,
          },
        ],
      },
      {
        id: 'general',
        title: t('General'),
        items: [
          {
            title: t('Messages'),
            url: '/playground',
            icon: MessageSquare,
            drillIn: true,
          },
          {
            title: t('Analytics'),
            url: '/dashboard/models',
            activeUrls: [
              '/dashboard/model-details',
              '/dashboard/keys',
              '/dashboard/caching',
              '/dashboard/flow',
              '/dashboard/performance',
              '/dashboard/users',
            ],
            icon: LineChart,
            drillIn: true,
          },
          {
            title: t('Keys'),
            url: '/keys',
            activeUrls: ['/keys/access'],
            icon: Key,
            drillIn: true,
          },
          {
            title: t('Logs'),
            url: logsUrl,
            activeUrls: [...LOGS_ACTIVE_URLS],
            configUrls: [...LOGS_ACTIVE_URLS],
            icon: FileText,
            drillIn: true,
          },
        ],
      },
      ...(platformItems.length > 0
        ? [
            {
              id: 'platform',
              title: t('Platform'),
              items: platformItems,
            },
          ]
        : []),
      {
        id: 'personal',
        title: t('Personal'),
        items: [
          {
            title: t('Wallet'),
            url: '/wallet',
            icon: Wallet,
          },
          {
            title: t('Profile'),
            url: '/profile',
            icon: User,
          },
          {
            title: t('Security & Access'),
            url: '/security',
            icon: ShieldCheck,
          },
        ],
      },
      {
        id: 'admin',
        title: t('Admin'),
        items: [
          {
            title: t('Channels'),
            url: '/channels',
            icon: Radio,
          },
          {
            title: t('Models'),
            url: '/models/metadata',
            icon: Box,
          },
          {
            title: t('Users'),
            url: '/users',
            icon: Users,
          },
          {
            title: t('Redemption Codes'),
            url: '/redemption-codes',
            icon: Ticket,
          },
          {
            title: t('Subscriptions'),
            url: '/subscriptions',
            icon: CreditCard,
          },
          {
            title: t('System Info'),
            url: '/system-info',
            icon: ServerCog,
            requiredRole: ROLE.SUPER_ADMIN,
          },
          {
            title: t('Plugins'),
            url: '/task-plugins',
            icon: PlugZap,
            requiredRole: ROLE.SUPER_ADMIN,
          },
          {
            title: t('Request processing'),
            url: '/request-processing',
            icon: Workflow,
            requiredRole: ROLE.SUPER_ADMIN,
          },
          {
            title: t('System Settings'),
            url: '/system-settings/site',
            activeUrls: ['/system-settings'],
            icon: Settings,
            requiredRole: ROLE.SUPER_ADMIN,
            drillIn: true,
            // Model pricing lives in System Settings.
            badge: badges.modelPricing,
          },
        ],
      },
    ]

    return { navGroups }
  }, [
    badges.modelPricing,
    isAuditLogsVisible,
    isCommonLogsVisible,
    isDrawingLogsVisible,
    isTaskLogsVisible,
    status,
    t,
  ])
}
