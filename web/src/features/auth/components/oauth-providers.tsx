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
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import {
  IconDiscord,
  IconGithub,
  IconLinuxDo,
  IconTelegram,
  IconWeChat,
} from '@/assets/brand-icons'
import { CustomOAuthIcon } from '@/components/custom-oauth-icon'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { useOAuthLogin } from '../hooks/use-oauth-login'
import type { SystemStatus } from '../types'

type OAuthProvidersProps = {
  status: SystemStatus | null
  disabled?: boolean
  className?: string
  onWeChatLogin?: () => void
  isWeChatLoading?: boolean
  redirectTo?: string
  hideDivider?: boolean
}

type ProviderButton = {
  key: string
  label: string
  onClick: () => void
  icon?: ReactNode
  disabled?: boolean
}

export function OAuthProviders(props: OAuthProvidersProps) {
  const { t } = useTranslation()
  const status = props.status
  const disabled = props.disabled ?? false
  const isWeChatLoading = props.isWeChatLoading ?? false
  const {
    isLoading,
    githubButtonText,
    githubButtonDisabled,
    handleGitHubLogin,
    handleDiscordLogin,
    handleOIDCLogin,
    handleLinuxDOLogin,
    handleTelegramLogin,
    handleCustomOAuthLogin,
  } = useOAuthLogin(status, props.redirectTo)

  const providerButtons: ProviderButton[] = []

  if (status?.wechat_login && props.onWeChatLogin) {
    providerButtons.push({
      key: 'wechat',
      label: t('Continue with WeChat'),
      onClick: props.onWeChatLogin,
      icon: <IconWeChat className='size-4 shrink-0' />,
      disabled: isWeChatLoading,
    })
  }

  if (status?.github_oauth) {
    providerButtons.push({
      key: 'github',
      label: githubButtonText || t('Continue with GitHub'),
      onClick: handleGitHubLogin,
      icon: <IconGithub className='size-4 shrink-0' />,
      disabled: githubButtonDisabled,
    })
  }

  if (status?.discord_oauth) {
    providerButtons.push({
      key: 'discord',
      label: t('Continue with Discord'),
      onClick: handleDiscordLogin,
      icon: <IconDiscord className='size-4 shrink-0' />,
    })
  }

  if (status?.oidc_enabled) {
    const oidcDisplayName = status.oidc_display_name?.trim() || 'OIDC'
    providerButtons.push({
      key: 'oidc',
      label: t('Continue with {{name}}', {
        name: oidcDisplayName,
      }),
      onClick: () => handleOIDCLogin(),
    })
    if (status.oidc_switch_providers?.includes('oidc')) {
      providerButtons.push({
        key: 'switch-oidc',
        label: t('Switch account on {{name}}', { name: oidcDisplayName }),
        onClick: () => handleOIDCLogin(true),
      })
    }
  }

  if (status?.linuxdo_oauth) {
    providerButtons.push({
      key: 'linuxdo',
      label: t('Continue with LinuxDO'),
      onClick: handleLinuxDOLogin,
      icon: <IconLinuxDo className='size-4 shrink-0' />,
    })
  }

  if (status?.telegram_oauth) {
    providerButtons.push({
      key: 'telegram',
      label: t('Continue with Telegram'),
      onClick: handleTelegramLogin,
      icon: (
        <IconTelegram className='size-4 shrink-0' data-icon='inline-start' />
      ),
    })
  }

  // Custom OAuth providers
  const customProviders = status?.custom_oauth_providers
  if (customProviders && customProviders.length > 0) {
    for (const provider of customProviders) {
      providerButtons.push({
        key: `custom-${provider.slug}`,
        label: t('Continue with {{name}}', { name: provider.name }),
        onClick: () => handleCustomOAuthLogin(provider),
        icon: <CustomOAuthIcon icon={provider.icon} />,
      })
      if (status?.oidc_switch_providers?.includes(provider.slug)) {
        providerButtons.push({
          key: `switch-${provider.slug}`,
          label: t('Switch account on {{name}}', { name: provider.name }),
          onClick: () => handleCustomOAuthLogin(provider, true),
        })
      }
    }
  }

  if (providerButtons.length === 0) return null

  const useTwoColumns = providerButtons.length >= 3
  const hasOddLastItem = useTwoColumns && providerButtons.length % 2 === 1

  return (
    <div className={cn('space-y-3', props.className)}>
      {!props.hideDivider && (
        <div className='auth-divider'>
          <span>{t('Or continue with')}</span>
        </div>
      )}

      <div
        className={cn(
          'grid gap-2.5',
          useTwoColumns ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
        )}
      >
        {providerButtons.map(
          ({ key, label, onClick, icon, disabled: extraDisabled }, idx) => (
            <Button
              key={key}
              variant='outline'
              type='button'
              disabled={disabled || isLoading || extraDisabled}
              onClick={onClick}
              className={cn(
                'auth-alt-btn w-full justify-center gap-2 px-3',
                hasOddLastItem &&
                  idx === providerButtons.length - 1 &&
                  'sm:col-span-2'
              )}
            >
              {icon}
              <span className='truncate'>{label}</span>
            </Button>
          )
        )}
      </div>
    </div>
  )
}
