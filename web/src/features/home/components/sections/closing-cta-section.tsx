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
import { ArrowRight, Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { BrandMark } from '@/components/brand-mark'

export interface ClosingCtaSectionProps {
  brandName: string
  logo?: string
  isAuthenticated: boolean
}

export function ClosingCtaSection(props: ClosingCtaSectionProps) {
  const { t } = useTranslation()

  if (props.isAuthenticated) {
    return null
  }

  return (
    <section
      className='cta-wrap'
      id='closingCta'
      data-home-section=''
      aria-labelledby='closingTitle'
    >
      <div className='wrap'>
        <div className='cta-banner reveal'>
          <BrandMark
            logo={props.logo}
            size={320}
            className='cta-watermark'
            decorative
          />

          <div className='cta-grid'>
            <div className='cta-copy'>
              <div className='cta-kicker'>
                <i />
                <span>
                  {t('{{brand}} · Ready whenever you are', {
                    brand: props.brandName,
                  })}
                </span>
              </div>

              <h2 id='closingTitle'>
                {t('Skip the lengthy setup,')}
                <br />
                {t('send your first request right now.')}
              </h2>

              <p>
                {t(
                  'Create an account to issue your dedicated API key, connect Claude, GPT, Gemini, and DeepSeek within minutes, and pay transparently for actual usage.'
                )}
              </p>
            </div>

            <div className='cta-panel'>
              <div className='cta-panel-head'>
                <span className='cta-panel-title'>
                  {t('Up and running in minutes')}
                </span>
                <span className='cta-panel-status'>
                  <i />
                  {t('All flagship models ready')}
                </span>
              </div>

              <div className='cta-panel-actions'>
                <Link to='/sign-up' className='btn-primary'>
                  <span>{t('Create account & get API key')}</span>
                  <ArrowRight aria-hidden='true' />
                </Link>
                <Link to='/pricing' className='btn-secondary'>
                  {t('Browse Models & Pricing')}
                </Link>
              </div>

              <div className='cta-panel-perks'>
                <span>
                  <Check aria-hidden='true' />
                  {t('Pay-as-you-go, no monthly fee')}
                </span>
                <span>
                  <Check aria-hidden='true' />
                  {t('Official SDK compatible')}
                </span>
                <span>
                  <Check aria-hidden='true' />
                  {t('Scoped keys & quota controls')}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
