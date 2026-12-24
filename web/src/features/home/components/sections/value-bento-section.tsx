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
                {t('02 · Multi-channel routing & failover')}
              </div>
              <h3>{t('Weighted routing with automatic channel failover')}</h3>
              <p>
                {t(
                  'Distribute requests across multiple upstream channels by priority and weight. When a channel hits rate limits or upstream errors before the first token, the gateway automatically retries a healthy backup.'
                )}
              </p>
            </div>

            <div className='mini-metrics'>
              <div className='mini-metric'>
                <strong>{t('Auto Failover')}</strong>
                <span>{t('Retry healthy channels on upstream errors')}</span>
              </div>
              <div className='mini-metric'>
                <strong>{t('Weighted Routing')}</strong>
                <span>
                  {t('Dispatch traffic by priority and channel weight')}
                </span>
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
                  'Supports upstream Prompt Caching discounts where providers offer them, with per-request latency, token usage, and billing breakdowns available in real time.'
                )}
              </p>
            </div>

            <div className='quota-bars' aria-hidden='true'>
              <div className='quota-row'>
                <span>{t('Code Assistant')}</span>
                <div className='quota-track'>
                  <div className='quota-fill clay' style={{ width: '54%' }} />
                </div>
                <span>54%</span>
              </div>
              <div className='quota-row'>
                <span>{t('Research & Writing')}</span>
                <div className='quota-track'>
                  <div className='quota-fill' style={{ width: '31%' }} />
                </div>
                <span>31%</span>
              </div>
              <div className='quota-row'>
                <span>{t('Multimodal')}</span>
                <div className='quota-track'>
                  <div className='quota-fill sage' style={{ width: '15%' }} />
                </div>
                <span>15%</span>
              </div>
            </div>
          </article>

          <article className='bento-card bento-wide tone-dark reveal'>
            <div>
              <div className='bento-kicker'>
                {t('04 · Token controls & access security')}
              </div>
              <h3>
                {t('Per-project quotas with fine-grained access control')}
              </h3>
              <p>
                {t(
                  'Issue scoped API keys by project, member, or client with custom model allowlists, IP restrictions, spend caps, and expiration dates—revoke any key without disrupting your main account, with full control over access and audit policies.'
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
                {t('IP allowlists & key expiration')}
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
          aria-label={t('Gateway capability highlights')}
        >
          <div className='stat-cell'>
            <strong>
              40<em>+</em>
            </strong>
            <span>{t('Upstream providers and model ecosystems')}</span>
          </div>
          <div className='stat-cell'>
            <strong>4</strong>
            <span>{t('Native API protocols with official SDK support')}</span>
          </div>
          <div className='stat-cell'>
            <strong>1</strong>
            <span>{t('Unified API key and billing ledger')}</span>
          </div>
          <div className='stat-cell'>
            <strong>0</strong>
            <span>{t('Code rewrites — just change your Base URL')}</span>
          </div>
        </div>
      </div>
    </section>
  )
}
