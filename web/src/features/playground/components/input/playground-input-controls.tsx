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
import { ArrowUpIcon, SquareIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { PromptInputButton } from '@/components/ai-elements/prompt-input'
import { ModelGroupSelector } from '@/components/model-group-selector'

import { getInputControlState } from '../../lib'
import type { GroupOption, ModelOption } from '../../types'

type PlaygroundInputControlsProps = {
  disabled?: boolean
  groups: GroupOption[]
  groupValue: string
  isGenerating?: boolean
  isModelLoading?: boolean
  models: ModelOption[]
  modelValue: string
  onGroupChange: (value: string) => void
  onModelChange: (value: string) => void
  onStop?: () => void
  text: string
  tools: ReactNode
}

export function PlaygroundInputControls({
  disabled,
  groups,
  groupValue,
  isGenerating,
  isModelLoading = false,
  models,
  modelValue,
  onGroupChange,
  onModelChange,
  onStop,
  text,
  tools,
}: PlaygroundInputControlsProps) {
  const { t } = useTranslation()
  const { canSubmit, isSelectorDisabled, shouldShowStop } =
    getInputControlState({
      disabled,
      groups,
      hasStopHandler: Boolean(onStop),
      isGenerating,
      isModelLoading,
      models,
      text,
    })

  const renderSelector = () => (
    <ModelGroupSelector
      selectedModel={modelValue}
      models={models}
      onModelChange={onModelChange}
      selectedGroup={groupValue}
      groups={groups}
      onGroupChange={onGroupChange}
      disabled={isSelectorDisabled}
      className='text-muted-foreground hover:bg-accent/70 hover:text-foreground h-8 rounded-lg border-transparent bg-transparent text-[13px] font-medium shadow-none'
    />
  )

  const renderSubmitButton = () =>
    shouldShowStop ? (
      <PromptInputButton
        aria-label={t('Stop')}
        className='bg-foreground text-background hover:bg-foreground/90 size-8 rounded-lg p-0 shadow-none'
        onClick={onStop}
        size='icon-sm'
        variant='default'
      >
        <SquareIcon className='size-3.5 fill-current' />
        <span className='sr-only'>{t('Stop')}</span>
      </PromptInputButton>
    ) : (
      <PromptInputButton
        aria-label={t('Send')}
        className='bg-chart-1 hover:bg-chart-1/90 disabled:bg-muted disabled:text-muted-foreground size-8 rounded-lg p-0 text-white shadow-none'
        disabled={!canSubmit}
        size='icon-sm'
        type='submit'
        variant='default'
      >
        <ArrowUpIcon className='size-4 stroke-[2.2]' />
        <span className='sr-only'>{t('Send')}</span>
      </PromptInputButton>
    )

  return (
    <div className='flex w-full items-center justify-between gap-2'>
      <div className='flex items-center gap-1'>{tools}</div>

      <div className='flex min-w-0 items-center gap-1.5'>
        {renderSelector()}
        {renderSubmitButton()}
      </div>
    </div>
  )
}
