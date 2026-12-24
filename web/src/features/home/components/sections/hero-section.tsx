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
import { ArrowRight } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { getLobeIcon } from '@/lib/lobe-icon'

import { mountBookBloom } from '../../lib/book-bloom-engine'
import { MARQUEE_MODELS } from '../../lib/home-data'

export interface HeroSectionProps {
  isAuthenticated: boolean
}

export function HeroSection(props: HeroSectionProps) {
  const { i18n, t } = useTranslation()
  const heroRef = useRef<HTMLElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const ecoBarRef = useRef<HTMLDivElement>(null)
  const [actionsShown, setActionsShown] = useState(false)

  const clipPrefix = useId().replaceAll(':', '')
  const clipOneId = `${clipPrefix}-one`
  const clipNineAId = `${clipPrefix}-nine-a`
  const clipNineBId = `${clipPrefix}-nine-b`
  const clipInkEdgeId = `${clipPrefix}-ink-edge`

  const activeLang = i18n.resolvedLanguage ?? i18n.language
  const isZhLocale = /^zh/i.test(activeLang)

  useEffect(() => {
    const hero = heroRef.current
    const canvas = canvasRef.current
    if (!hero || !canvas) return

    return mountBookBloom({
      canvas,
      hero,
      onSubtitleComplete: () => {
        setActionsShown(true)
      },
    })
  }, [isZhLocale])

  useEffect(() => {
    const ecoBar = ecoBarRef.current
    if (!ecoBar || typeof IntersectionObserver === 'undefined') return

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (entry) {
          ecoBar.classList.toggle('offscreen', !entry.isIntersecting)
        }
      },
      { rootMargin: '120px 0px' }
    )
    observer.observe(ecoBar)
    return () => observer.disconnect()
  }, [])

  const ratioOneSvg = (
    <span className='ratio idea'>
      <span className='digits'>1%</span>
      <svg aria-hidden='true' viewBox='0 0 120 103'>
        <defs>
          <clipPath id={clipOneId}>
            <path d='M3 31Q20 22 36 7Q41 2 46 6Q50 9 47 16C40 36 30 68 26 90L24 96Q16 95 15 88C16 76 27 41 33 20Q18 33 8 36Q4 36 3 31Z' />
          </clipPath>
        </defs>
        <path
          className='nib'
          pathLength={1}
          strokeWidth={18}
          clipPath={`url(#${clipOneId})`}
          d='M3 34Q22 24 43 8C36 30 22 71 19 96'
        />
        <path
          className='spark'
          d='M66 -7Q67 3 76 4Q67 5 66 15Q65 6 57 5Q65 3 66 -7Z'
        />
        <g transform='translate(55 7) rotate(-2 32 50)'>
          <path
            className='nib'
            pathLength={1}
            strokeWidth={5.9}
            d='M20 30C26 16 12 15 6 28C0 42 14 44 20 30Z'
          />
          <path
            className='nib'
            pathLength={1}
            strokeWidth={6.5}
            d='M55 14Q26 48 4 82'
          />
          <path
            className='nib'
            pathLength={1}
            strokeWidth={6.2}
            d='M58 68C64 51 48 53 43 67C37 82 53 83 58 68Z'
          />
        </g>
      </svg>
    </span>
  )

  const ratioNinetyNineSvg = (
    <span className='ratio tokens'>
      <span className='digits'>99%</span>
      <svg aria-hidden='true' viewBox='0 0 188 103'>
        <defs>
          <clipPath id={clipNineAId}>
            <path d='M54 25C53 2 32 4 16 21C-4 42 1 65 22 62Q37 60 45 49Q38 69 14 92Q11 97 19 97C39 85 61 45 57 26Q56 24 54 25Z M46 29C46 40 29 55 19 54C5 51 31 10 44 16Q49 19 46 29Z' />
          </clipPath>
        </defs>
        <path
          className='nib'
          pathLength={1}
          strokeWidth={17}
          clipPath={`url(#${clipNineAId})`}
          d='M51 28C52 -5 4 20 10 50C15 72 54 48 53 25C52 55 34 78 14 96'
        />
        <g transform='translate(3 0)'>
          <defs>
            <clipPath id={clipNineBId}>
              <path d='M114 22C113 3 96 0 81 10C62 21 51 51 68 58Q82 65 102 46C96 62 83 78 72 88Q66 95 76 95C92 86 119 46 116 25L114 22Z M106 26C103 40 84 55 75 50C65 44 88 10 100 13Q108 14 106 26Z' />
            </clipPath>
          </defs>
          <path
            className='nib'
            pathLength={1}
            strokeWidth={18}
            clipPath={`url(#${clipNineBId})`}
            d='M110 25C108 -9 54 29 70 51C82 65 110 40 111 22C109 53 91 76 71 94'
          />
        </g>
        <g transform='translate(124 4) rotate(-2 32 50)'>
          <path
            className='nib'
            pathLength={1}
            strokeWidth={5.9}
            d='M20 30C26 16 12 15 6 28C0 42 14 44 20 30Z'
          />
          <path
            className='nib'
            pathLength={1}
            strokeWidth={6.5}
            d='M55 14Q26 48 4 82'
          />
          <path
            className='nib'
            pathLength={1}
            strokeWidth={6.2}
            d='M58 68C64 51 48 53 43 67C37 82 53 83 58 68Z'
          />
        </g>
      </svg>
    </span>
  )

  const tokenBrush = (
    <span className='stressed'>
      <span className='letter token-word' lang='en'>
        Token
      </span>
      <svg
        className='brush'
        aria-hidden='true'
        viewBox='0 0 356 24'
        preserveAspectRatio='none'
        fill='none'
      >
        <defs>
          <clipPath id={clipInkEdgeId}>
            <path d='M0 17Q47 8 110 6C162 4 220 2 268 4Q320 5 351 9L355 10L346 11Q322 10 299 10L306 11L283 10L292 11C194 9 109 12 29 20L32 19L15 21L20 19L4 21Z M8 23Q116 10 219 12Q106 13 41 21L45 20Z M231 13Q295 11 342 14L327 14L331 15Q297 13 231 13Z M87 7Q119 3 141 4Z' />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipInkEdgeId})`}>
          <path
            className='swash'
            d='M-3 20C83 7 238 3 357 11'
            pathLength={1}
            strokeWidth={25}
            stroke='#D97757'
          />
          <path
            className='swash'
            d='M0 20C88 9 228 7 356 11'
            pathLength={1}
            strokeWidth={1.2}
            stroke='#bf5c3f'
            opacity={0.48}
          />
          <path
            className='swash'
            d='M1 18C100 6 270 5 352 11'
            pathLength={1}
            strokeWidth={0.7}
            stroke='#ffdeb6'
            opacity={0.45}
          />
        </g>
      </svg>
    </span>
  )

  return (
    <div className='hero-stage' data-home-section=''>
      <main className='wrap' id='home' ref={heroRef}>
        <article>
          <h1
            className={isZhLocale ? undefined : 'hero-title-intl'}
            aria-label={t('Genius is 1% inspiration, plus 99% Token')}
          >
            {isZhLocale ? (
              <>
                <span className='verse' aria-hidden='true'>
                  <span className='letter'>天</span>
                  <span className='letter'>才</span>
                  <span className='letter'>是</span>
                  {ratioOneSvg}
                  <span className='letter'>的</span>
                  <span className='letter'>灵</span>
                  <span className='letter'>感</span>
                </span>
                <span className='verse next' aria-hidden='true'>
                  <span className='letter'>加</span>
                  <span className='letter'>上</span>
                  {ratioNinetyNineSvg}
                  <span className='letter'>的</span>
                  {tokenBrush}
                </span>
              </>
            ) : (
              <>
                <span className='verse' aria-hidden='true'>
                  <span className='letter'>{t('Genius is')}</span>
                  {ratioOneSvg}
                  <span className='letter'>{t('inspiration,')}</span>
                </span>
                <span className='verse next' aria-hidden='true'>
                  <span className='letter'>{t('plus')}</span>
                  {ratioNinetyNineSvg}
                  {tokenBrush}
                </span>
              </>
            )}
          </h1>

          <p className='hero-sub'>
            <span className='line-in'>
              {t('“One interface to the world’s frontier models.')}
            </span>
            <span className='line-in'>
              {t(
                'Leave the integration to us, and keep the 1% inspiration to yourself.”'
              )}
            </span>
          </p>

          <div className={`hero-actions${actionsShown ? ' shown' : ''}`}>
            <div className='hero-cta-row'>
              {props.isAuthenticated ? (
                <Link to='/dashboard' className='btn-primary'>
                  <span>{t('Go to Dashboard')}</span>
                  <ArrowRight aria-hidden='true' />
                </Link>
              ) : (
                <Link to='/sign-up' className='btn-primary'>
                  <span>{t('Create Account')}</span>
                  <ArrowRight aria-hidden='true' />
                </Link>
              )}
              <Link to='/pricing' className='btn-secondary'>
                {t('Browse Models & Pricing')}
              </Link>
            </div>

            <div className='hero-meta' aria-label={t('Key highlights')}>
              <span className='hero-meta-item'>
                <span className='hero-meta-dot' />
                {t('Native OpenAI / Anthropic / Gemini compatibility')}
              </span>
              <span className='hero-meta-item'>
                <span className='hero-meta-dot sage' />
                {t('Direct access to leading global models')}
              </span>
              <span className='hero-meta-item'>
                <span className='hero-meta-dot iris' />
                {t('Transparent pay-as-you-go billing')}
              </span>
            </div>
          </div>
        </article>

        <figure className='garden'>
          <canvas
            ref={canvasRef}
            width={738}
            height={667}
            role='img'
            aria-label={t(
              'A closed book lands gently and opens its pages as branches grow from the spine and flowers bloom.'
            )}
          />
        </figure>
      </main>

      <div
        className='ecosystem-bar'
        ref={ecoBarRef}
        aria-label={t('Supported AI model ecosystems')}
      >
        <div className='ecosystem-inner'>
          <span className='ecosystem-label'>
            {t('Unified access to leading model ecosystems')}
          </span>
          <div className='marquee-viewport'>
            <div className='marquee-track'>
              <div className='marquee-group'>
                {MARQUEE_MODELS.map((item) => (
                  <span className='logo-item' key={`primary-${item.id}`}>
                    <span className='logo-item-icon' aria-hidden='true'>
                      {getLobeIcon(item.iconName, 22)}
                    </span>
                    <span className='logo-item-label'>{item.label}</span>
                  </span>
                ))}
              </div>
              <div className='marquee-group' aria-hidden='true'>
                {MARQUEE_MODELS.map((item) => (
                  <span className='logo-item' key={`clone-${item.id}`}>
                    <span className='logo-item-icon'>
                      {getLobeIcon(item.iconName, 22)}
                    </span>
                    <span className='logo-item-label'>{item.label}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
