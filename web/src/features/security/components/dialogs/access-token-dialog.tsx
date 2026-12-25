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
import { ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export function AccessTokenDialog(props: {
  token: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
      title={t('Access tokens')}
      description={t('Copy this token now. It will not be shown again.')}
      contentClassName='gap-4 p-5 sm:max-w-[480px] sm:p-6'
      headerClassName='gap-1.5 pb-0'
      titleClassName='font-sans text-[17px] font-semibold tracking-tight'
      footerClassName='border-border/60 bg-muted/20 -mx-5 -mb-5 border-t px-5 py-3.5 sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-3.5'
      contentHeight='auto'
      footer={
        <Button onClick={props.onClose} className='h-9 px-4 text-[13px]'>
          {t('Close')}
        </Button>
      }
    >
      <div className='space-y-3'>
        <div className='flex items-start gap-2.5 rounded-lg border border-amber-500/25 bg-amber-500/[0.07] px-3 py-2.5 text-xs text-amber-800 dark:text-amber-300'>
          <ShieldCheck className='mt-0.5 size-4 shrink-0' aria-hidden='true' />
          <span>{t('Copy this token now. It will not be shown again.')}</span>
        </div>
        <div className='space-y-1.5'>
          <Label
            htmlFor='generated-access-token'
            className='text-[13px] font-medium'
          >
            {t('Token')}
          </Label>
          <div className='flex gap-2'>
            <Input
              id='generated-access-token'
              value={props.token}
              readOnly
              autoComplete='off'
              className='h-10 rounded-lg font-mono text-xs shadow-none'
            />
            <CopyButton
              value={props.token}
              variant='outline'
              tooltip={t('Copy token')}
              aria-label={t('Copy token')}
              className='h-10 w-10 shrink-0 rounded-lg'
            />
          </div>
        </div>
      </div>
    </Dialog>
  )
}
