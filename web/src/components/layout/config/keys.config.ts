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

function getKeysNavGroups(t: TFunction): NavGroup[] {
  return [
    {
      id: 'keys-workspace',
      items: [
        {
          title: t('Model API Keys'),
          url: '/keys',
        },
        {
          title: t('Admin Keys'),
          url: '/keys/access',
        },
      ],
    },
  ]
}

/**
 * Nested sidebar view for Keys (`/keys` and `/keys/access`).
 *
 * Matches Claude Platform's drill-in sidebar (`← Keys`) with two
 * clean workspace entries separating model API keys from admin access tokens.
 */
export const KEYS_VIEW: SidebarView = {
  id: 'keys',
  title: 'Keys',
  pathPattern: /^\/keys(\/|$)/,
  filterBySidebarConfig: true,
  parent: {
    to: '/dashboard/overview',
    label: 'Back to Dashboard',
  },
  getNavGroups: getKeysNavGroups,
}
