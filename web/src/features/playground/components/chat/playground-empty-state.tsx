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
import {
  BarChart3Icon,
  Code2Icon,
  FileTextIcon,
  GraduationCapIcon,
  PenLineIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

type PlaygroundEmptyStateProps = {
  onSelectPrompt: (prompt: string) => void
}

const STARTER_PILLS = [
  { icon: PenLineIcon, labelKey: 'Write', promptKey: 'Write' },
  { icon: GraduationCapIcon, labelKey: 'Learn', promptKey: 'Get advice' },
  { icon: Code2Icon, labelKey: 'Code', promptKey: 'Code' },
  { icon: BarChart3Icon, labelKey: 'Analyze', promptKey: 'Analyze data' },
  { icon: FileTextIcon, labelKey: 'Summarize', promptKey: 'Summarize text' },
] as const

export function PlaygroundEmptyState(props: PlaygroundEmptyStateProps) {
  const { t } = useTranslation()

  return (
    <div className='mt-4 flex flex-wrap items-center justify-center gap-2'>
      {STARTER_PILLS.map(({ icon: Icon, labelKey, promptKey }) => {
        const label = t(labelKey)
        const prompt = t(promptKey)

        return (
          <Button
            key={labelKey}
            type='button'
            variant='outline'
            onClick={() => props.onSelectPrompt(prompt)}
            className='border-border/90 bg-card text-foreground/85 hover:bg-accent/70 hover:text-foreground h-9 gap-2 rounded-xl px-3.5 text-[13px] font-normal shadow-none'
          >
            <Icon
              className='text-muted-foreground size-3.5 stroke-[1.7]'
              aria-hidden='true'
            />
            <span>{label}</span>
          </Button>
        )
      })}
    </div>
  )
}
