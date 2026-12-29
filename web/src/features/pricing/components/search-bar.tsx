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
import { Search, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export interface SearchBarProps {
  value: string
  onChange: (value: string) => void
  onClear: () => void
  placeholder?: string
  size?: 'default' | 'lg'
  className?: string
}

export function SearchBar(props: SearchBarProps) {
  const { t } = useTranslation()
  const inputRef = useRef<HTMLInputElement>(null)
  const isLarge = props.size === 'lg'

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        inputRef.current?.focus()
      }
      if (e.key === 'Escape' && document.activeElement === inputRef.current) {
        inputRef.current?.blur()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [])

  return (
    <div className={cn('relative', props.className)}>
      <Search
        className={cn(
          'text-muted-foreground/65 pointer-events-none absolute top-1/2 -translate-y-1/2',
          isLarge ? 'left-3.5 size-4' : 'left-3 size-3.5'
        )}
      />
      <input
        ref={inputRef}
        type='text'
        placeholder={props.placeholder || t('Search models...')}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        className={cn(
          'border-border/80 bg-card placeholder:text-muted-foreground/60 shadow-[0_1px_2px_rgba(20,20,19,0.03)] dark:shadow-none',
          'hover:border-foreground/20',
          'focus:border-foreground/30 focus:ring-foreground/8 focus:ring-3',
          'w-full rounded-xl border text-sm transition-all outline-none',
          isLarge ? 'h-10.5 pr-14 pl-10' : 'h-9 pr-14 pl-9'
        )}
        aria-label={t('Search models')}
      />
      <div className='absolute top-1/2 right-2.5 flex -translate-y-1/2 items-center gap-1'>
        {props.value ? (
          <Button
            type='button'
            variant='ghost'
            size='icon'
            onClick={props.onClear}
            className='text-muted-foreground/70 hover:text-foreground size-6 rounded-md'
            aria-label={t('Clear search')}
          >
            <X className='size-3.5' />
          </Button>
        ) : (
          <kbd className='bg-muted/60 text-muted-foreground border-border/70 pointer-events-none hidden rounded-md border px-1.5 py-0.5 font-mono text-[10px] sm:inline-block'>
            ⌘K
          </kbd>
        )}
      </div>
    </div>
  )
}
