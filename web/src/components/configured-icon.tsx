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
import { useState, type ReactNode } from 'react'

import { ReactIconByName } from '@/components/react-icon-by-name'

/**
 * Resolves a backend-provided image URL to https only. Rejects http:,
 * data:, blob:, file:, relative paths, and URLs with userinfo, which are unsafe
 * or ambiguous in <img src/>.
 */
function normalizeHttpIconUrl(raw: string | undefined | null): string | null {
  if (!raw) return null
  const s = raw.trim()
  if (!s) return null
  if (!/^https:\/\//i.test(s)) return null

  let url: URL
  try {
    url = new URL(s)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') {
    return null
  }
  if (url.username || url.password) {
    return null
  }
  return url.toString()
}

interface ConfiguredIconProps {
  icon?: string
  className: string
  label?: string
  fallback?: ReactNode
}

export function ConfiguredIcon({
  icon,
  className,
  label,
  fallback,
}: ConfiguredIconProps) {
  const [failedImage, setFailedImage] = useState<string>()
  const value = icon?.trim()
  if (!value) return fallback ?? null
  const url = normalizeHttpIconUrl(value)
  if (url) {
    if (url === failedImage) return fallback ?? null
    return (
      <img
        src={url}
        alt={label ?? ''}
        className={className}
        style={{ objectFit: 'contain' }}
        loading='lazy'
        decoding='async'
        referrerPolicy='no-referrer'
        onError={() => setFailedImage(url)}
      />
    )
  }
  return (
    <ReactIconByName
      name={value}
      className={className}
      title={label}
      aria-hidden={label ? undefined : true}
      fallback={fallback}
    />
  )
}
