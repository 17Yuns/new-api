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
import { SearchIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { useSearch } from '@/context/search-provider'
import { cn } from '@/lib/utils'

import { Button } from './ui/button'

type SearchProps = {
  className?: string
  type?: React.HTMLInputTypeAttribute
  placeholder?: string
}

export function Search({ className = '', placeholder }: SearchProps) {
  const { t } = useTranslation()
  const { setOpen } = useSearch()
  const resolvedPlaceholder = placeholder ?? t('Search')
  const isApplePlatform =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)

  return (
    <Button
      variant='outline'
      className={cn(
        'bg-muted/75 border-border/80 group text-muted-foreground hover:bg-muted hover:text-foreground relative h-8 w-full flex-1 justify-start rounded-lg text-[13px] font-normal shadow-none sm:w-44 sm:pe-16 md:flex-none lg:w-64',
        className
      )}
      onClick={() => setOpen(true)}
      aria-label={resolvedPlaceholder}
    >
      <SearchIcon
        aria-hidden='true'
        className='text-muted-foreground/80 absolute start-2.5 top-1/2 -translate-y-1/2'
        size={14}
      />
      <span className='ms-5 truncate'>{resolvedPlaceholder}</span>
      <span
        aria-hidden='true'
        className='pointer-events-none absolute end-1.5 top-1/2 hidden -translate-y-1/2 items-center gap-1 select-none sm:flex'
      >
        <kbd className='bg-background/90 border-border text-muted-foreground inline-flex h-5 items-center rounded border px-1.5 font-sans text-[10.5px] font-medium'>
          {isApplePlatform ? '⌘' : 'Ctrl'}
        </kbd>
        <kbd className='bg-background/90 border-border text-muted-foreground inline-flex h-5 items-center rounded border px-1.5 font-sans text-[10.5px] font-medium'>
          {t('K')}
        </kbd>
      </span>
    </Button>
  )
}
