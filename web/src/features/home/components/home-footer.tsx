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
import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BrandMark } from '@/components/brand-mark'
import { Dialog } from '@/components/dialog'
import { Footer } from '@/components/layout/components/footer'
import { Button } from '@/components/ui/button'
import { useStatus } from '@/hooks/use-status'
import { useSystemConfig } from '@/hooks/use-system-config'

import { NOTO_SERIF_SC_OFL_LICENSE } from '../lib/font-license'

const DEFAULT_DOCS_URL = 'https://docs.newapi.pro'
const CURRENT_YEAR = new Date().getFullYear()

export interface HomeFooterProps {
  brandName: string
  logo?: string
  isAuthenticated: boolean
}

export function HomeFooter(props: HomeFooterProps) {
  const { t } = useTranslation()
  const { footerHtml } = useSystemConfig()
  const { status } = useStatus()
  const [licenseOpen, setLicenseOpen] = useState(false)

  const handleBackToTop = useCallback(() => {
    if (typeof window !== 'undefined' && window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }, [])

  if (footerHtml) {
    return <Footer />
  }

  const docsUrl =
    typeof status?.docs_link === 'string' && status.docs_link.trim() !== ''
      ? status.docs_link.trim()
      : DEFAULT_DOCS_URL

  return (
    <>
      <div className='site-footer'>
        <footer className='wrap'>
          <div className='footer-top'>
            <div className='footer-brand-col'>
              <Link
                to='/'
                className='footer-brand-row'
                onClick={handleBackToTop}
              >
                <BrandMark
                  logo={props.logo}
                  size={26}
                  className='footer-brand-icon'
                  decorative
                />
                <span>{props.brandName}</span>
              </Link>
              <p className='footer-desc'>
                {t(
                  'A unified global AI model API platform for developers and teams—native multi-provider protocols, reliable routes, and transparent billing.'
                )}
              </p>
            </div>

            <div className='footer-col'>
              <h4>{t('Product')}</h4>
              <ul>
                <li>
                  <Link to='/pricing'>{t('Models & Pricing')}</Link>
                </li>
                {props.isAuthenticated && (
                  <li>
                    <Link to='/rankings'>{t('Rankings')}</Link>
                  </li>
                )}
                <li>
                  {props.isAuthenticated ? (
                    <Link to='/dashboard'>{t('Console')}</Link>
                  ) : (
                    <Link to='/sign-in'>{t('Sign in to account')}</Link>
                  )}
                </li>
              </ul>
            </div>

            <div className='footer-col'>
              <h4>{t('Developers')}</h4>
              <ul>
                <li>
                  <a href={docsUrl} target='_blank' rel='noopener noreferrer'>
                    {t('Developer Docs')}
                  </a>
                </li>
                <li>
                  <a href='#gateway'>{t('API Examples')}</a>
                </li>
                <li>
                  <a href='#capabilities'>{t('Key Advantages')}</a>
                </li>
                <li>
                  <a href='#workflow'>{t('Quick Start')}</a>
                </li>
              </ul>
            </div>

            <div className='footer-col'>
              <h4>{t('About & Licensing')}</h4>
              <ul>
                <li>
                  <Link to='/about'>{t('About Us')}</Link>
                </li>
                {status?.user_agreement_enabled ? (
                  <li>
                    <Link to='/user-agreement'>{t('User Agreement')}</Link>
                  </li>
                ) : null}
                {status?.privacy_policy_enabled ? (
                  <li>
                    <Link to='/privacy-policy'>{t('Privacy Policy')}</Link>
                  </li>
                ) : null}
                <li>
                  <button type='button' onClick={() => setLicenseOpen(true)}>
                    {t('Font License (SIL OFL 1.1)')}
                  </button>
                </li>
              </ul>
            </div>
          </div>

          <div className='footer-bottom'>
            <span className='credit'>
              &copy; {CURRENT_YEAR} {props.brandName}
            </span>
            <div className='footer-legal'>
              <span>{t('Embedded Noto Serif SC under SIL OFL 1.1')}</span>
              <span aria-hidden='true'>·</span>
              <span>
                {t('Powered by')}{' '}
                <a
                  href='https://github.com/QuantumNous/new-api'
                  target='_blank'
                  rel='noopener noreferrer'
                >
                  New API
                </a>
              </span>
            </div>
          </div>
        </footer>
      </div>

      <Dialog
        open={licenseOpen}
        onOpenChange={setLicenseOpen}
        title={t('Font License')}
        description={t(
          'The embedded Noto Serif SC subset on this page is licensed under the SIL Open Font License 1.1.'
        )}
        contentClassName='sm:max-w-2xl'
        contentHeight='auto'
        footer={
          <Button
            type='button'
            variant='outline'
            onClick={() => setLicenseOpen(false)}
          >
            {t('Close')}
          </Button>
        }
      >
        <pre
          lang='en'
          className='bg-muted/60 text-muted-foreground max-h-[52vh] overflow-auto rounded-lg p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap'
        >
          {NOTO_SERIF_SC_OFL_LICENSE}
        </pre>
      </Dialog>
    </>
  )
}
