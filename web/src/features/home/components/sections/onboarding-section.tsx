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
import { useTranslation } from 'react-i18next'

export interface OnboardingSectionProps {
  apiOrigin: string
  brandName: string
}

export function OnboardingSection(props: OnboardingSectionProps) {
  const { t } = useTranslation()
  const baseUrl = `${props.apiOrigin.replace(/\/+$/, '')}/v1`

  return (
    <section
      className='section-block tinted'
      id='workflow'
      data-home-section=''
      aria-labelledby='workflowTitle'
    >
      <div className='wrap'>
        <div className='reveal'>
          <div className='eyebrow'>
            <svg viewBox='0 0 24 24' aria-hidden='true'>
              <path d='M12 2Q12.5 11 21 12Q12.5 13 12 22Q11.5 13 3 12Q11.5 11 12 2Z' />
            </svg>
            <span>{t('Get started in three steps')}</span>
          </div>

          <h2 className='editorial-title' id='workflowTitle'>
            {t('From key creation to first response in minutes.')}
          </h2>
        </div>

        <div className='steps-grid'>
          <article className='step-card reveal'>
            <span className='step-num'>01</span>
            <h3>{t('Issue your dedicated API key')}</h3>
            <p>
              {t(
                'Sign up and create dedicated API keys with per-project or per-member model allowlists, spend caps, and expiration—enable or revoke anytime.'
              )}
            </p>
            <span className='step-code'>sk-your-api-key-••••</span>
          </article>

          <article className='step-card reveal'>
            <span className='step-num'>02</span>
            <h3>{t('Set the unified Base URL')}</h3>
            <p>
              {t(
                'Point the Base URL of your official SDK, Claude Code, or desktop client to {{brand}}—no changes needed to your message format or streaming logic.',
                { brand: props.brandName }
              )}
            </p>
            <span className='step-code'>{`BASE_URL = ${baseUrl}`}</span>
          </article>

          <article className='step-card reveal'>
            <span className='step-num'>03</span>
            <h3>{t('Switch models by task at will')}</h3>
            <p>
              {t(
                'Claude for writing, DeepSeek for reasoning, Gemini for multimodal tasks—just change the model name and leave the rest to us.'
              )}
            </p>
            <span className='step-code'>
              model: &quot;claude-sonnet-5-5&quot;
            </span>
          </article>
        </div>
      </div>
    </section>
  )
}
