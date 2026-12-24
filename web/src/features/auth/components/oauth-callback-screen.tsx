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
import { Loader2, Send, Shield, UserRound, type LucideIcon } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import {
  IconDiscord,
  IconGithub,
  IconLinuxDo,
  IconWeChat,
} from '@/assets/brand-icons'

import { AuthLayout } from '../auth-layout'

type OAuthCallbackScreenProps = {
  provider: string
  mode: 'login' | 'bind' | 'verify'
}

type ProviderMeta = {
  label: string
  Icon: LucideIcon | ((props: { className?: string }) => React.JSX.Element)
}

const providerDictionary: Record<string, ProviderMeta> = {
  github: {
    label: 'GitHub',
    Icon: (props: { className?: string }) => (
      <IconGithub className={props.className} focusable='false' />
    ),
  },
  discord: {
    label: 'Discord',
    Icon: (props: { className?: string }) => (
      <IconDiscord className={props.className} focusable='false' />
    ),
  },
  oidc: { label: 'OIDC', Icon: Shield },
  linuxdo: {
    label: 'LinuxDO',
    Icon: (props: { className?: string }) => (
      <IconLinuxDo className={props.className} focusable='false' />
    ),
  },
  telegram: { label: 'Telegram', Icon: Send },
  wechat: {
    label: 'WeChat',
    Icon: (props: { className?: string }) => (
      <IconWeChat className={props.className} focusable='false' />
    ),
  },
}

export function OAuthCallbackScreen(props: OAuthCallbackScreenProps) {
  const { t } = useTranslation()
  const { label, Icon } = useMemo(() => {
    const normalized = props.provider?.toLowerCase() ?? ''
    return (
      providerDictionary[normalized] || {
        label: 'account',
        Icon: UserRound,
      }
    )
  }, [props.provider])

  const providerLabel = t(label)
  let headline = t('Signing you in with {{provider}}', {
    provider: providerLabel,
  })
  let description = t('Hang tight while we finish connecting your account.')
  let secondaryNote = t(
    "You'll be redirected automatically. You can return to the previous page if nothing happens after a few seconds."
  )
  if (props.mode === 'bind') {
    headline = t('Binding your {{provider}} account', {
      provider: providerLabel,
    })
    description = t(
      'Hang tight while we securely link this account to your profile.'
    )
  }
  if (props.mode === 'verify') {
    headline = t('Verifying your {{provider}} account', {
      provider: providerLabel,
    })
    description = t('Confirming the account linked to your profile.')
  }
  if (props.mode !== 'login') {
    secondaryNote = t('Return to the original window to continue.')
  }

  return (
    <AuthLayout>
      <div className='w-full space-y-6 py-2'>
        <div className='flex flex-col items-center space-y-4 text-center'>
          <div className='auth-status-badge' aria-hidden='true'>
            <Icon className='size-7' />
          </div>
          <div className='space-y-2'>
            <h2 className='auth-heading text-center'>{headline}</h2>
            <p className='auth-subtext'>{description}</p>
          </div>
        </div>

        <div className='auth-legal-box space-y-2 text-center'>
          <div className='flex items-center justify-center gap-2 text-sm font-medium'>
            <Loader2 className='size-4 animate-spin' />
            <span>{t('Processing OAuth response...')}</span>
          </div>
          <p className='text-muted-foreground text-xs leading-5'>
            {secondaryNote}
          </p>
          <p className='text-muted-foreground/80 text-xs leading-5'>
            {t(
              'This may take a few moments while we validate the request and update your session.'
            )}
          </p>
        </div>
      </div>
    </AuthLayout>
  )
}
