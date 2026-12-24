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
import { Check, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useInterfaceLanguage } from '@/hooks/use-interface-language'
import {
  INTERFACE_LANGUAGE_OPTIONS,
  type InterfaceLanguageCode,
} from '@/i18n/languages'
import { cn } from '@/lib/utils'

const FIVE_POINT_STAR =
  '0,-5 1.12,-1.55 4.76,-1.55 1.82,0.59 2.94,4.05 0,1.91 -2.94,4.05 -1.82,0.59 -4.76,-1.55 -1.12,-1.55'

const US_STRIPE_Y = [0, 3.08, 6.15, 9.23, 12.31, 15.38, 18.46]
const US_STAR_COORDS: [number, number][] = [
  [2.2, 2.2],
  [4.8, 2.2],
  [7.4, 2.2],
  [10.0, 2.2],
  [3.5, 5.2],
  [6.1, 5.2],
  [8.7, 5.2],
  [2.2, 8.2],
  [4.8, 8.2],
  [7.4, 8.2],
  [10.0, 8.2],
]

const BAUHINIA_ANGLES = [0, 72, 144, 216, 288]

type LanguageFlagProps = {
  code: string
  className?: string
}

function LanguageFlag(props: LanguageFlagProps) {
  const code = props.code as InterfaceLanguageCode

  return (
    <svg
      viewBox='0 0 28 20'
      aria-hidden='true'
      className={cn(
        'h-5 w-7 shrink-0 overflow-hidden rounded-[4px] shadow-[0_0_0_1px_rgba(0,0,0,0.08)] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.12)]',
        props.className
      )}
    >
      {code === 'zhCN' && (
        <>
          <rect width='28' height='20' fill='#DE2910' />
          <polygon
            points={FIVE_POINT_STAR}
            transform='translate(5.5 5.5) scale(0.56)'
            fill='#FFDE00'
          />
          <polygon
            points={FIVE_POINT_STAR}
            transform='translate(10.2 2.4) rotate(23) scale(0.2)'
            fill='#FFDE00'
          />
          <polygon
            points={FIVE_POINT_STAR}
            transform='translate(11.9 4.5) rotate(45) scale(0.2)'
            fill='#FFDE00'
          />
          <polygon
            points={FIVE_POINT_STAR}
            transform='translate(11.9 7.2) scale(0.2)'
            fill='#FFDE00'
          />
          <polygon
            points={FIVE_POINT_STAR}
            transform='translate(10.2 9.3) rotate(23) scale(0.2)'
            fill='#FFDE00'
          />
        </>
      )}

      {code === 'zhTW' && (
        <>
          <rect width='28' height='20' fill='#DE2910' />
          {BAUHINIA_ANGLES.map((angle) => (
            <g key={angle} transform={`rotate(${angle} 14 10)`}>
              <path
                d='M14 10 C12.5 8.1 12.6 5.2 14.3 4.3 C15.7 5.2 15.8 7.6 14 10 Z'
                fill='#FFFFFF'
              />
              <circle cx='14.2' cy='6.7' r='0.45' fill='#DE2910' />
            </g>
          ))}
        </>
      )}

      {code === 'en' && (
        <>
          <rect width='28' height='20' fill='#FFFFFF' />
          {US_STRIPE_Y.map((y) => (
            <rect key={y} x='0' y={y} width='28' height='1.54' fill='#B22234' />
          ))}
          <rect width='12.2' height='10.77' fill='#3C3B6E' />
          {US_STAR_COORDS.map(([cx, cy]) => (
            <circle
              key={`${cx}-${cy}`}
              cx={cx}
              cy={cy}
              r='0.58'
              fill='#FFFFFF'
            />
          ))}
        </>
      )}

      {code === 'fr' && (
        <>
          <rect x='0' width='9.34' height='20' fill='#002395' />
          <rect x='9.33' width='9.34' height='20' fill='#FFFFFF' />
          <rect x='18.66' width='9.34' height='20' fill='#ED2939' />
        </>
      )}

      {code === 'ja' && (
        <>
          <rect width='28' height='20' fill='#FFFFFF' />
          <circle cx='14' cy='10' r='5.6' fill='#BC002D' />
        </>
      )}

      {code === 'ru' && (
        <>
          <rect y='0' width='28' height='6.67' fill='#FFFFFF' />
          <rect y='6.67' width='28' height='6.67' fill='#0039A6' />
          <rect y='13.33' width='28' height='6.67' fill='#D52B1E' />
        </>
      )}

      {code === 'vi' && (
        <>
          <rect width='28' height='20' fill='#DA251D' />
          <polygon
            points={FIVE_POINT_STAR}
            transform='translate(14 10)'
            fill='#FFFF00'
          />
        </>
      )}
    </svg>
  )
}

type LanguageDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function LanguageDialog(props: LanguageDialogProps) {
  const { t } = useTranslation()
  const { currentLanguage, changeLanguage } = useInterfaceLanguage()
  const [query, setQuery] = useState('')

  const filteredLanguages = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) return INTERFACE_LANGUAGE_OPTIONS

    return INTERFACE_LANGUAGE_OPTIONS.filter(
      (lang) =>
        lang.nativeName.toLowerCase().includes(keyword) ||
        lang.englishName.toLowerCase().includes(keyword) ||
        lang.label.toLowerCase().includes(keyword) ||
        lang.code.toLowerCase().includes(keyword)
    )
  }, [query])

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setQuery('')
    }
    props.onOpenChange(nextOpen)
  }

  const handleSelect = (code: string) => {
    void changeLanguage(code)
    handleOpenChange(false)
  }

  return (
    <Dialog open={props.open} onOpenChange={handleOpenChange}>
      <DialogContent className='gap-4 rounded-2xl p-5 sm:max-w-2xl sm:p-6'>
        <DialogHeader>
          <DialogTitle className='text-lg font-semibold tracking-tight'>
            {t('Choose your language')}
          </DialogTitle>
        </DialogHeader>

        <div className='relative'>
          <Search
            className='text-muted-foreground pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2'
            aria-hidden='true'
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('Search languages')}
            aria-label={t('Search languages')}
            className='h-10 rounded-xl ps-9 text-sm shadow-none'
          />
        </div>

        {filteredLanguages.length > 0 ? (
          <div
            role='radiogroup'
            aria-label={t('Choose your language')}
            className='grid max-h-[60vh] grid-cols-1 gap-2 overflow-y-auto pe-1 sm:grid-cols-2 md:grid-cols-3'
          >
            {filteredLanguages.map((lang) => {
              const isSelected = currentLanguage === lang.code
              return (
                <button
                  key={lang.code}
                  type='button'
                  role='radio'
                  aria-checked={isSelected}
                  onClick={() => handleSelect(lang.code)}
                  className={cn(
                    'flex items-center gap-3 rounded-xl px-3.5 py-3 text-left transition-colors outline-none',
                    'focus-visible:ring-ring focus-visible:ring-2',
                    isSelected
                      ? 'bg-accent/90 ring-border ring-1'
                      : 'hover:bg-muted/75'
                  )}
                >
                  <LanguageFlag code={lang.code} />
                  <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
                    <span className='text-foreground truncate text-[14px] leading-snug font-medium'>
                      {lang.nativeName}
                    </span>
                    <span className='text-muted-foreground truncate text-xs leading-snug'>
                      {lang.englishName}
                    </span>
                  </span>
                  {isSelected && (
                    <Check
                      className='text-foreground size-4 shrink-0 stroke-[2.2]'
                      aria-hidden='true'
                    />
                  )}
                </button>
              )
            })}
          </div>
        ) : (
          <div className='text-muted-foreground py-10 text-center text-sm'>
            {t('No languages found')}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
