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

import type { NavGroup, SidebarView } from '../types'

function getLogsNavGroups(t: TFunction): NavGroup[] {
  return [
    {
      id: 'logs-workspace',
      items: [
        {
          title: t('Model Calls'),
          url: '/usage-logs/common',
        },
        {
          title: t('Media Tasks'),
          url: '/usage-logs/task',
          activeUrls: ['/usage-logs/drawing'],
          configUrls: ['/usage-logs/task', '/usage-logs/drawing'],
        },
        {
          title: t('API Access Logs'),
          url: '/usage-logs/api-access',
          configUrls: ['/usage-logs/audit'],
        },
        {
          title: t('Console Audit'),
          url: '/usage-logs/audit',
        },
      ],
    },
  ]
}

/**
 * Nested sidebar view for Logs (`/usage-logs/*`).
 *
 * Matches Claude Platform's drill-in sidebar (`← Logs`) with four distinct
 * workspaces: model calls, unified sync/async media tasks, Admin Key API
 * access logs, and browser session console audit logs.
 */
export const LOGS_VIEW: SidebarView = {
  id: 'logs',
  title: 'Logs',
  pathPattern: /^\/usage-logs(\/|$)/,
  filterBySidebarConfig: true,
  parent: {
    to: '/dashboard/overview',
    label: 'Back to Dashboard',
  },
  getNavGroups: getLogsNavGroups,
}
