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
import type { TFunction } from 'i18next'

import { ROLE } from '@/lib/roles'

import type { NavGroup, SidebarView } from '../types'

function getAnalyticsNavGroups(t: TFunction): NavGroup[] {
  return [
    {
      id: 'analytics-workspace',
      items: [
        {
          title: t('Overview'),
          url: '/dashboard/models',
        },
        {
          title: t('Models'),
          url: '/dashboard/model-details',
        },
        {
          title: t('Keys & Groups'),
          url: '/dashboard/keys',
        },
        {
          title: t('Caching'),
          url: '/dashboard/caching',
        },
        {
          title: t('Flow'),
          url: '/dashboard/flow',
        },
        {
          title: t('Performance'),
          url: '/dashboard/performance',
        },
        {
          title: t('Users'),
          url: '/dashboard/users',
          requiredRole: ROLE.ADMIN,
        },
      ],
    },
  ]
}

/**
 * Nested sidebar view for Analytics (`/dashboard/*` excluding `/dashboard/overview`).
 *
 * Matches Claude Platform's drill-in sidebar with a full-width clickable
 * `← Analytics` header and flat text-first analytical perspectives.
 */
export const ANALYTICS_VIEW: SidebarView = {
  id: 'analytics',
  title: 'Analytics',
  pathPattern:
    /^\/dashboard\/(models|model-details|keys|caching|flow|performance|users)(\/|$)/,
  filterBySidebarConfig: true,
  parent: {
    to: '/dashboard/overview',
    label: 'Back to Dashboard',
  },
  getNavGroups: getAnalyticsNavGroups,
}
