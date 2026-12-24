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

function getConversationNavGroups(t: TFunction): NavGroup[] {
  return [
    {
      id: 'conversation-workspace',
      items: [
        {
          title: t('Messages'),
          url: '/playground',
        },
        {
          title: t('Usage Logs'),
          url: '/usage-logs/common',
        },
        {
          title: t('Task Logs'),
          url: '/usage-logs/task',
          activeUrls: ['/usage-logs/drawing'],
          configUrls: ['/usage-logs/drawing', '/usage-logs/task'],
        },
        {
          title: t('API Keys'),
          url: '/keys',
        },
        {
          title: t('Clients'),
          type: 'chat-presets',
        },
      ],
    },
  ]
}

/**
 * Nested sidebar view for `/playground` and embedded `/chat/*` presets.
 *
 * Mirrors Claude Platform's clean drill-in `Messages` sidebar with a
 * centered workspace title, back arrow, and minimalist text-first navigation.
 */
export const CONVERSATION_VIEW: SidebarView = {
  id: 'conversation',
  title: 'Messages',
  pathPattern: /^\/(playground|chat)(\/|$)/,
  filterBySidebarConfig: true,
  parent: {
    to: '/dashboard/overview',
    label: 'Back to Dashboard',
  },
  getNavGroups: getConversationNavGroups,
}
