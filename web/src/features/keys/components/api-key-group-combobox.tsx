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
import { ChevronsUpDown, Lock } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { useMediaQuery } from '@/hooks'
import { getLobeIcon } from '@/lib/lobe-icon'
import { cn } from '@/lib/utils'

import {
  AUTO_GROUP_FRAME_CLASS_NAME,
  AutoGroupFlowBorder,
  GroupRatioBadge,
} from './auto-group-visuals'

export type ApiKeyGroupOption = {
  value: string
  label: string
  desc?: string
  ratio?: number | string
  icon?: string
  locked?: boolean
  lockReason?: string
}

type ApiKeyGroupComboboxProps = {
  options: ApiKeyGroupOption[]
  value?: string
  onValueChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
}

export function ApiKeyGroupCombobox({
  options,
  value,
  onValueChange,
  placeholder,
  disabled,
}: ApiKeyGroupComboboxProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [searchValue, setSearchValue] = useState('')
  const shouldReduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const selectedOption = options.find((option) => option.value === value)
  const isAutoSelected = selectedOption?.value === 'auto'

  const filteredOptions = useMemo(() => {
    const search = searchValue.trim().toLowerCase()
    if (!search) return options

    return options.filter((option) => {
      const ratioText = String(option.ratio ?? '').toLowerCase()
      return (
        option.value.toLowerCase().includes(search) ||
        option.label.toLowerCase().includes(search) ||
        option.desc?.toLowerCase().includes(search) ||
        option.icon?.toLowerCase().includes(search) ||
        ratioText.includes(search)
      )
    })
  }, [options, searchValue])

  const handleSelect = (selectedValue: string) => {
    const target = options.find((option) => option.value === selectedValue)
    if (target?.locked) return
    onValueChange(selectedValue)
    setOpen(false)
    setSearchValue('')
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type='button'
            variant='outline'
            role='combobox'
            aria-expanded={open}
            data-auto-group-effect={isAutoSelected ? 'trigger' : undefined}
            disabled={disabled}
            className={cn(
              'border-input bg-background hover:bg-muted/35 hover:text-foreground data-popup-open:border-ring data-popup-open:ring-ring/20 relative h-10 w-full justify-between gap-2 rounded-lg px-3 py-0 text-start font-normal shadow-none transition-[background-color,border-color,box-shadow] duration-150 data-popup-open:ring-[3px]',
              isAutoSelected &&
                cn(
                  AUTO_GROUP_FRAME_CLASS_NAME,
                  'hover:border-primary/55 data-popup-open:border-primary/55 data-popup-open:ring-primary/20'
                )
            )}
          />
        }
      >
        {isAutoSelected && (
          <AutoGroupFlowBorder shouldReduceMotion={shouldReduceMotion} />
        )}
        <span className='flex min-w-0 flex-1 items-center justify-between gap-2'>
          {selectedOption ? (
            <span className='flex min-w-0 items-center gap-2.5'>
              {selectedOption.icon && (
                <span
                  data-slot='group-option-logo'
                  aria-hidden='true'
                  className='inline-flex size-5 shrink-0 items-center justify-center [&_svg]:size-5!'
                >
                  {getLobeIcon(selectedOption.icon, 20)}
                </span>
              )}
              <span className='flex min-w-0 items-baseline gap-2'>
                <span className='text-foreground inline-flex shrink-0 items-center gap-1.5 text-[13.5px] font-medium'>
                  {selectedOption.locked && (
                    <Lock
                      className='text-warning size-3.5 shrink-0'
                      aria-hidden='true'
                    />
                  )}
                  {selectedOption.label}
                </span>
                {selectedOption.locked ? (
                  <span className='text-warning truncate text-xs'>
                    {t('Locked')}
                  </span>
                ) : (
                  selectedOption.desc &&
                  selectedOption.desc !== selectedOption.label && (
                    <span className='text-muted-foreground truncate text-xs'>
                      {selectedOption.desc}
                    </span>
                  )
                )}
              </span>
            </span>
          ) : (
            <span className='text-muted-foreground truncate text-[13.5px]'>
              {placeholder || t('Select a group')}
            </span>
          )}
          <span className='shrink-0'>
            <GroupRatioBadge
              ratio={selectedOption?.ratio}
              isAuto={isAutoSelected}
              shouldReduceMotion={shouldReduceMotion}
            />
          </span>
        </span>
        <ChevronsUpDown
          aria-hidden='true'
          className='text-muted-foreground/70 size-3.5 shrink-0'
        />
      </PopoverTrigger>
      <PopoverContent
        className='data-closed:zoom-out-100 data-open:zoom-in-100 data-[side=bottom]:slide-in-from-top-0 data-[side=left]:slide-in-from-right-0 data-[side=right]:slide-in-from-left-0 data-[side=top]:slide-in-from-bottom-0 w-[var(--anchor-width)] overflow-hidden rounded-xl p-0 shadow-lg data-closed:duration-75 data-open:duration-100'
        onWheel={(event) => event.stopPropagation()}
        onTouchMove={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <Command shouldFilter={false}>
          <CommandInput
            placeholder={t('Search...')}
            value={searchValue}
            onValueChange={setSearchValue}
          />
          <CommandList className='max-h-[320px] p-1'>
            <CommandEmpty>{t('No group found.')}</CommandEmpty>
            <CommandGroup className='p-0'>
              {filteredOptions.map((option) => {
                const isAutoOption = option.value === 'auto'
                const showDesc = Boolean(
                  option.desc && option.desc !== option.label
                )

                return (
                  <CommandItem
                    key={option.value}
                    value={option.value}
                    disabled={option.locked}
                    data-checked={value === option.value ? 'true' : undefined}
                    data-locked={option.locked ? 'true' : undefined}
                    data-auto-group-effect={isAutoOption ? 'option' : undefined}
                    onSelect={() => handleSelect(option.value)}
                    title={option.locked ? option.lockReason : undefined}
                    className={cn(
                      'data-[selected=true]:bg-muted/75 flex items-center gap-3 rounded-lg px-2 py-2 transition-colors',
                      option.locked && 'cursor-not-allowed opacity-65',
                      isAutoOption &&
                        cn(
                          AUTO_GROUP_FRAME_CLASS_NAME,
                          'border-primary/35 data-[selected=true]:border-primary/55'
                        )
                    )}
                  >
                    {isAutoOption && (
                      <AutoGroupFlowBorder
                        shouldReduceMotion={shouldReduceMotion}
                      />
                    )}
                    {option.icon && (
                      <span
                        data-slot='group-option-logo'
                        aria-hidden='true'
                        className='inline-flex size-6 shrink-0 items-center justify-center [&_svg]:size-6!'
                      >
                        {getLobeIcon(option.icon, 24)}
                      </span>
                    )}
                    <span className='min-w-0 flex-1'>
                      <span className='text-foreground flex items-center gap-1.5 truncate text-[13.5px] font-medium'>
                        <span className='truncate'>{option.label}</span>
                        {option.locked && (
                          <span className='border-warning/40 bg-warning/10 text-warning inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] leading-none font-medium'>
                            <Lock className='size-2.5' aria-hidden='true' />
                            {t('Locked')}
                          </span>
                        )}
                      </span>
                      {option.locked && option.lockReason ? (
                        <span className='text-warning block truncate text-xs'>
                          {option.lockReason}
                        </span>
                      ) : (
                        showDesc && (
                          <span className='text-muted-foreground block truncate text-xs'>
                            {option.desc}
                          </span>
                        )
                      )}
                    </span>
                    <GroupRatioBadge
                      ratio={option.ratio}
                      isAuto={isAutoOption}
                      shouldReduceMotion={shouldReduceMotion}
                    />
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
