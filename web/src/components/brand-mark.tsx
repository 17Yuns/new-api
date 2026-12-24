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
import { DEFAULT_LOGO } from '@/lib/constants'

const Z_SEAL_HALF_PATH =
  'M12.16 10.84A29 29 0 0 1 57.04 46.63C49.8 48.2 37.2 47.4 24.4 44.5C28.8 39.8 41.4 27.2 49.0 18.6C51.1 16.2 50.5 13.3 47.4 13.8C41.0 15.5 34.4 15.9 27.0 13.6C21.4 11.8 16.8 10.9 12.16 10.84Z'

export interface BrandMarkProps {
  logo?: string
  size?: number
  className?: string
  decorative?: boolean
}

export function BrandMark(props: BrandMarkProps) {
  const size = props.size ?? 30
  const hasCustomLogo =
    Boolean(props.logo) &&
    props.logo !== DEFAULT_LOGO &&
    props.logo !== '/logo.png'

  if (hasCustomLogo) {
    return (
      <img
        src={props.logo}
        alt=''
        aria-hidden={props.decorative ? 'true' : undefined}
        width={size}
        height={size}
        className={props.className}
      />
    )
  }

  return (
    <svg
      xmlns='http://www.w3.org/2000/svg'
      viewBox='0 0 64 64'
      width={size}
      height={size}
      aria-hidden='true'
      className={props.className}
    >
      <path d={Z_SEAL_HALF_PATH} fill='currentColor' stroke='none' />
      <path
        d={Z_SEAL_HALF_PATH}
        fill='currentColor'
        stroke='none'
        transform='rotate(180 32 32)'
      />
    </svg>
  )
}
