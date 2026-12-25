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
import { getLobeIcon } from '@/lib/lobe-icon'
import { resolveModelProvider } from '@/lib/model-provider'
import { cn } from '@/lib/utils'

interface ModelLogoProps {
  modelName: string
  /** Rendered icon pixel size. Defaults to 15 when framed, 14 when inline. */
  size?: number
  /** Wraps the logo in a subtle 24px rounded tile for uniform list/table alignment. */
  framed?: boolean
  /** Optional chart series color used as a fallback dot when no provider icon matches. */
  fallbackColor?: string
  className?: string
}

export function ModelLogo(props: ModelLogoProps) {
  const framed = props.framed ?? false
  const iconSize = props.size ?? (framed ? 15 : 14)
  const provider = resolveModelProvider(props.modelName)
  const title = provider ? (provider.label ?? provider.name) : props.modelName

  let content: React.ReactNode
  if (provider?.icon) {
    content = getLobeIcon(provider.icon, iconSize)
  } else if (props.fallbackColor) {
    content = (
      <span
        data-slot='model-logo-dot'
        className='size-2.5 rounded-full'
        style={{ backgroundColor: props.fallbackColor }}
      />
    )
  } else {
    content = (
      <span
        data-slot='model-logo-monogram'
        className='text-muted-foreground font-mono text-[10px] leading-none font-semibold'
      >
        {props.modelName.trim().charAt(0).toUpperCase() || '?'}
      </span>
    )
  }

  return (
    <span
      data-slot='model-logo'
      title={title}
      aria-hidden='true'
      className={cn(
        'inline-flex shrink-0 items-center justify-center',
        framed && 'bg-muted/55 border-border/60 size-6 rounded-md border',
        !framed &&
          !provider?.icon &&
          !props.fallbackColor &&
          'bg-muted/70 size-4 rounded',
        props.className
      )}
    >
      {content}
    </span>
  )
}
