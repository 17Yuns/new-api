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
import { Shield } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { getLobeIcon } from '@/lib/lobe-icon'

const ROUTE_NODES = [
  { id: 'claude', label: 'Claude', iconName: 'Claude.Color' },
  { id: 'gpt', label: 'GPT', iconName: 'OpenAI' },
  { id: 'gemini', label: 'Gemini', iconName: 'Gemini.Color' },
  { id: 'deepseek', label: 'DeepSeek', iconName: 'DeepSeek.Color' },
] as const

export interface ValueBentoSectionProps {
  brandName: string
}

export function ValueBentoSection(props: ValueBentoSectionProps) {
  const { t } = useTranslation()

  return (
    <section
      className='section-block'
      id='capabilities'
      data-home-section=''
      aria-labelledby='capTitle'
    >
      <div className='wrap'>
        <div className='section-head-split reveal'>
          <div>
            <div className='eyebrow'>
              <svg viewBox='0 0 24 24' aria-hidden='true'>
                <path d='M12 2Q12.5 11 21 12Q12.5 13 12 22Q11.5 13 3 12Q11.5 11 12 2Z' />
              </svg>
              <span>{t('Why {{brand}}', { brand: props.brandName })}</span>
            </div>

            <h2 className='editorial-title' id='capTitle'>
              {t('Crafted for real creation,')}
              <br />
              {t('bringing frontier models within easy reach.')}
            </h2>
          </div>

          <p className='editorial-lead'>
            {t(
              'No separate vendor accounts, international billing headaches, or sudden rate limits. Access the world’s top models from one account—stable, low-latency, with every cent accounted for.'
            )}
          </p>
        </div>

        <div className='bento'>
          <article className='bento-card bento-wide tone-clay reveal'>
            <div>
              <div className='bento-kicker'>
                {t('01 · Global models in one place')}
              </div>
              <h3>{t('One account to the world’s leading AI models')}</h3>
              <p>
                {t(
                  'Unite flagship models from Anthropic, OpenAI, Google, DeepSeek, Qwen, and Kimi across coding, reasoning, long-form writing, and multimodal vision. One balance, pay as you go—say goodbye to multi-vendor cards and account bans.'
                )}
              </p>
            </div>

            <div className='route-diagram' aria-hidden='true'>
              <span className='route-node'>sk-••••</span>
              <span className='route-arrow'>→</span>
              <span className='route-hub'>{props.brandName}</span>
              <span className='route-arrow'>→</span>
              {ROUTE_NODES.map((node) => (
                <span className='route-node' key={node.id}>
                  {getLobeIcon(node.iconName, 15)}
                  <span>{node.label}</span>
                </span>
              ))}
            </div>
          </article>

          <article className='bento-card bento-narrow tone-sage reveal'>
            <div>
              <div className='bento-kicker'>
                {t('02 · Dedicated low-latency routes')}
              </div>
              <h3>
                {t('Rock-solid under high concurrency, uninterrupted sessions')}
              </h3>
              <p>
                {t(
                  'Enterprise multi-region acceleration switches routes seamlessly in milliseconds when congestion or spikes hit. From long Claude Code refactors to production traffic, responses stay consistently smooth.'
                )}
              </p>
            </div>

            <div className='mini-metrics' aria-hidden='true'>
              <div className='mini-metric'>
                <strong>99.9%</strong>
                <span>{t('High-availability dedicated output')}</span>
              </div>
              <div className='mini-metric'>
                <strong>&lt; 50ms</strong>
                <span>{t('Seamless automatic route failover')}</span>
              </div>
            </div>
          </article>

          <article className='bento-card bento-narrow tone-iris reveal'>
            <div>
              <div className='bento-kicker'>
                {t('03 · Transparent billing & cache savings')}
              </div>
              <h3>
                {t(
                  'Exact pay-as-you-go billing, transparent down to every call'
                )}
              </h3>
              <p>
                {t(
                  'No subscriptions or minimum spend. Native Prompt Caching discounts significantly lower coding and long-context costs, with real-time latency and billing breakdowns for every request.'
                )}
              </p>
            </div>

            <div className='quota-bars' aria-hidden='true'>
              <div className='quota-row'>
                <span>{t('Code Assistant')}</span>
                <div className='quota-track'>
                  <div className='quota-fill clay' style={{ width: '68%' }} />
                </div>
                <span>68%</span>
              </div>
              <div className='quota-row'>
                <span>{t('Research & Writing')}</span>
                <div className='quota-track'>
                  <div className='quota-fill' style={{ width: '32%' }} />
                </div>
                <span>32%</span>
              </div>
              <div className='quota-row'>
                <span>{t('Cache Savings')}</span>
                <div className='quota-track'>
                  <div className='quota-fill sage' style={{ width: '82%' }} />
                </div>
                <span>-82%</span>
              </div>
            </div>
          </article>

          <article className='bento-card bento-wide tone-dark reveal'>
            <div>
              <div className='bento-kicker'>
                {t('04 · Token controls & privacy protection')}
              </div>
              <h3>
                {t(
                  'Per-project quotas with zero retention of your business data'
                )}
              </h3>
              <p>
                {t(
                  'Issue dedicated API keys by project, member, or client with custom model allowlists, spend caps, and expiration dates—revoke any key without disrupting your main account. End-to-end encrypted relay, never stored or used for training.'
                )}
              </p>
            </div>

            <div className='security-tags'>
              <span>
                <Shield aria-hidden='true' />
                {t('Scoped sub-keys & spend caps')}
              </span>
              <span>
                <Shield aria-hidden='true' />
                {t('Per-key model allowlists')}
              </span>
              <span>
                <Shield aria-hidden='true' />
                {t('Zero storage of prompts or code')}
              </span>
              <span>
                <Shield aria-hidden='true' />
                {t('Passkey & 2FA protection')}
              </span>
            </div>
          </article>
        </div>

        <div
          className='stats-strip reveal'
          aria-label={t('Platform service metrics')}
        >
          <div className='stat-cell'>
            <strong>
              100<em>+</em>
            </strong>
            <span>{t('Leading global flagship models ready to call')}</span>
          </div>
          <div className='stat-cell'>
            <strong>
              99.9<em>%</em>
            </strong>
            <span>{t('Multi-node dedicated route uptime')}</span>
          </div>
          <div className='stat-cell'>
            <strong>
              90<em>%</em>
            </strong>
            <span>{t('Maximum savings on Prompt Caching hits')}</span>
          </div>
          <div className='stat-cell'>
            <strong>0</strong>
            <span>{t('Business prompts or code retained')}</span>
          </div>
        </div>
      </div>
    </section>
  )
}
