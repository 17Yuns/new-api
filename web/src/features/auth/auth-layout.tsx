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
import { Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { BrandMark } from '@/components/brand-mark'
import { LanguageSwitcher } from '@/components/language-switcher'
import { ThemeSwitch } from '@/components/theme-switch'
import { Skeleton } from '@/components/ui/skeleton'
import { useStatus } from '@/hooks/use-status'
import { useSystemConfig } from '@/hooks/use-system-config'
import { DEFAULT_SYSTEM_NAME } from '@/lib/constants'
import { getLobeIcon } from '@/lib/lobe-icon'

import './styles/auth.css'

const CURRENT_YEAR = new Date().getFullYear()
const DEFAULT_DOCS_URL = 'https://docs.newapi.pro'

const FEATURED_MODELS = [
  { id: 'claude', label: 'Claude', iconName: 'Claude.Color' },
  { id: 'openai', label: 'OpenAI', iconName: 'OpenAI' },
  { id: 'gemini', label: 'Gemini', iconName: 'Gemini.Color' },
  { id: 'deepseek', label: 'DeepSeek', iconName: 'DeepSeek.Color' },
] as const

type AuthLayoutProps = {
  children: ReactNode
}

export function AuthLayout(props: AuthLayoutProps) {
  const { t } = useTranslation()
  const { systemName, logo, loading } = useSystemConfig()
  const { status } = useStatus()

  const brandName =
    systemName && systemName !== DEFAULT_SYSTEM_NAME
      ? systemName
      : t('PurplePolaris')

  const docsUrl =
    typeof status?.docs_link === 'string' && status.docs_link.trim() !== ''
      ? status.docs_link.trim()
      : DEFAULT_DOCS_URL

  return (
    <div className='auth-atelier'>
      <aside className='auth-aside' aria-label={t('Brand overview')}>
        <BrandMark
          logo={logo}
          size={340}
          className='auth-watermark'
          decorative
        />

        <Link
          to='/'
          className='auth-brand'
          aria-label={t('{{brand}} Home', { brand: brandName })}
        >
          {loading ? (
            <>
              <Skeleton className='size-[30px] rounded-full' />
              <Skeleton className='h-6 w-24' />
            </>
          ) : (
            <>
              <BrandMark
                logo={logo}
                size={30}
                className='auth-brand-icon'
                decorative
              />
              <span>{brandName}</span>
            </>
          )}
        </Link>

        <div className='auth-aside-body'>
          <div className='auth-kicker'>
            <i />
            <span>
              {t('{{brand}} · Unified AI Model Gateway', { brand: brandName })}
            </span>
          </div>

          <p className='auth-aside-title'>
            {t('One account to the world’s frontier models.')}
          </p>

          <p className='auth-aside-lead'>
            {t(
              'Keep your official SDKs and tools—switch seamlessly across Claude, GPT, Gemini, and DeepSeek with transparent pay-as-you-go billing.'
            )}
          </p>

          <div className='auth-pillars'>
            <div className='auth-pillar'>
              <span className='auth-pillar-dot' aria-hidden='true' />
              <div>
                <strong>{t('Native multi-protocol integration')}</strong>
                <span>
                  {t(
                    'Anthropic Messages · OpenAI Responses · Google Gemini · Chat'
                  )}
                </span>
              </div>
            </div>

            <div className='auth-pillar'>
              <span className='auth-pillar-dot sage' aria-hidden='true' />
              <div>
                <strong>{t('Transparent billing & cache savings')}</strong>
                <span>
                  {t(
                    'Native Prompt Caching discounts with zero monthly subscription'
                  )}
                </span>
              </div>
            </div>

            <div className='auth-pillar'>
              <span className='auth-pillar-dot iris' aria-hidden='true' />
              <div>
                <strong>{t('Scoped keys & zero data retention')}</strong>
                <span>
                  {t(
                    'Per-project spend caps, Passkey & 2FA protection, never stored for training'
                  )}
                </span>
              </div>
            </div>
          </div>

          <div className='auth-models-strip' aria-hidden='true'>
            {FEATURED_MODELS.map((model) => (
              <span className='auth-model-pill' key={model.id}>
                {getLobeIcon(model.iconName, 15)}
                <span>{model.label}</span>
              </span>
            ))}
          </div>
        </div>

        <div className='auth-aside-foot'>
          <span>
            &copy; {CURRENT_YEAR} {brandName}
          </span>
        </div>
      </aside>

      <div className='auth-main'>
        <div className='auth-topbar'>
          <Link
            to='/'
            className='auth-topbar-brand'
            aria-label={t('{{brand}} Home', { brand: brandName })}
          >
            {loading ? (
              <>
                <Skeleton className='size-[26px] rounded-full' />
                <Skeleton className='h-5 w-20' />
              </>
            ) : (
              <>
                <BrandMark
                  logo={logo}
                  size={26}
                  className='auth-brand-icon'
                  decorative
                />
                <span>{brandName}</span>
              </>
            )}
          </Link>

          <div className='auth-topbar-actions'>
            <div className='auth-utility-group'>
              <LanguageSwitcher />
              <span className='auth-utility-sep' aria-hidden='true' />
              <ThemeSwitch />
            </div>

            <Link
              to='/'
              className='auth-back-link'
              aria-label={t('Back to home')}
            >
              <ArrowLeft className='size-3.5' aria-hidden='true' />
              <span>{t('Back to home')}</span>
            </Link>
          </div>
        </div>

        <main className='auth-stage'>
          <div className='auth-card'>{props.children}</div>
        </main>

        <footer className='auth-main-foot'>
          <span className='auth-foot-mobile-only'>
            &copy; {CURRENT_YEAR} {brandName}
          </span>

          <nav
            className='auth-main-foot-links'
            aria-label={t('Site navigation')}
          >
            <Link to='/pricing'>{t('Models & Pricing')}</Link>
            <a href={docsUrl} target='_blank' rel='noopener noreferrer'>
              {t('Developer Docs')}
            </a>
            <Link to='/about'>{t('About')}</Link>
            {status?.user_agreement_enabled ? (
              <Link to='/user-agreement'>{t('User Agreement')}</Link>
            ) : null}
            {status?.privacy_policy_enabled ? (
              <Link to='/privacy-policy'>{t('Privacy Policy')}</Link>
            ) : null}
          </nav>
        </footer>
      </div>
    </div>
  )
}
