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
import { Link2 } from 'lucide-react'

import { ConfiguredIcon } from '@/components/configured-icon'

const providerIcons = new Map([
  ['github', 'SiGithub'],
  ['gitlab', 'SiGitlab'],
  ['gitea', 'SiGitea'],
  ['nextcloud', 'SiNextcloud'],
  ['keycloak', 'SiKeycloak'],
  ['authentik', 'SiAuthentik'],
  ['openid', 'SiOpenid'],
])

export function CustomOAuthIcon({
  icon,
  className = 'size-4 shrink-0',
}: {
  icon?: string
  className?: string
}) {
  const name = icon?.trim() ?? ''
  return (
    <ConfiguredIcon
      icon={providerIcons.get(name.toLowerCase()) ?? name}
      className={className}
      fallback={<Link2 aria-hidden='true' className={className} />}
    />
  )
}
