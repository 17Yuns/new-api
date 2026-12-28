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
import type {
  UserGroupBadgeConfig,
  UserGroupBadgeMap,
} from '@/lib/user-group-badge'
import { useSystemConfigStore } from '@/stores/system-config-store'

const EMPTY_BADGES: UserGroupBadgeMap = {}

export function useUserGroupBadges(): UserGroupBadgeMap {
  return useSystemConfigStore(
    (state) => state.config.userGroupBadges ?? EMPTY_BADGES
  )
}

export function useUserGroupBadge(
  group?: string | null
): UserGroupBadgeConfig | undefined {
  const key = group?.trim()
  return useSystemConfigStore((state) =>
    key ? state.config.userGroupBadges?.[key] : undefined
  )
}
