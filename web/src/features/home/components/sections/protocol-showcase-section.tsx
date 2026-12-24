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
import { Fragment, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { getLobeIcon } from '@/lib/lobe-icon'

import {
  buildCodeSample,
  type CodeLanguage,
  type CodeTokenKind,
} from '../../lib/code-samples'
import { CODE_MODEL_CHIPS, ECOSYSTEM_CLIENTS } from '../../lib/home-data'

const LANGUAGE_TABS: ReadonlyArray<{ id: CodeLanguage; label: string }> = [
  { id: 'python', label: 'Python' },
  { id: 'node', label: 'Node.js' },
  { id: 'curl', label: 'cURL' },
]

function getTokenClassName(kind: CodeTokenKind): string | undefined {
  if (kind === 'plain') return undefined
  return `tok-${kind}`
}

export interface ProtocolShowcaseSectionProps {
  apiOrigin: string
}

export function ProtocolShowcaseSection(props: ProtocolShowcaseSectionProps) {
  const { t } = useTranslation()
  const [selectedModel, setSelectedModel] = useState(
    CODE_MODEL_CHIPS[0]?.id ?? 'claude-sonnet-5-5'
  )
  const [selectedLang, setSelectedLang] = useState<CodeLanguage>('python')

  const sample = useMemo(
    () =>
      buildCodeSample({
        lang: selectedLang,
        model: selectedModel,
        apiOrigin: props.apiOrigin,
        promptText: t(
          'Summarize the advantages of a multi-model API gateway in one sentence.'
        ),
        comments: {
          anthropic: t(
            'Use the Anthropic Messages native protocol directly with Claude models'
          ),
          responses: t(
            'Use the OpenAI Responses native protocol directly with GPT models'
          ),
          gemini: t(
            'Use the official Google GenAI SDK directly with Gemini models'
          ),
          chat: t(
            'Use OpenAI Chat Completions compatible protocol to switch models freely'
          ),
        },
      }),
    [props.apiOrigin, selectedLang, selectedModel, t]
  )

  return (
    <section
      className='section-block'
      id='gateway'
      data-home-section=''
      aria-labelledby='gatewayTitle'
    >
      <div className='wrap code-grid'>
        <div className='reveal'>
          <div className='eyebrow'>
            <svg viewBox='0 0 24 24' aria-hidden='true'>
              <path d='M12 2Q12.5 11 21 12Q12.5 13 12 22Q11.5 13 3 12Q11.5 11 12 2Z' />
            </svg>
            <span>{t('Native multi-protocol integration')}</span>
          </div>

          <h2 className='editorial-title' id='gatewayTitle'>
            {t('Keep the official SDK,')}
            <br />
            {t('change just one base URL.')}
          </h2>

          <p className='editorial-lead'>
            {t(
              'Natively supports Anthropic Messages, OpenAI Responses, Google Gemini, and Chat Completions protocols. No business-code rewrites or lost native features—point your Base URL to this gateway with your key and call the world’s best models reliably.'
            )}
          </p>

          <div
            className='model-chips'
            role='group'
            aria-label={t('Switch sample model and native protocol')}
          >
            {CODE_MODEL_CHIPS.map((chip) => (
              <button
                key={chip.id}
                type='button'
                className='model-chip'
                data-tone={chip.tone}
                aria-pressed={selectedModel === chip.id}
                onClick={() => setSelectedModel(chip.id)}
              >
                <i />
                <span>{chip.id}</span>
              </button>
            ))}
          </div>
        </div>

        <div
          className='code-card reveal'
          aria-label={t('Multi-language native protocol API examples')}
        >
          <div className='code-head'>
            <div
              className='code-tabs'
              role='tablist'
              aria-label={t('Switch programming language')}
            >
              {LANGUAGE_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type='button'
                  role='tab'
                  aria-selected={selectedLang === tab.id}
                  onClick={() => setSelectedLang(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <CopyButton
              value={sample.raw}
              variant='ghost'
              size='sm'
              className='code-copy-btn'
              iconClassName='size-3.5'
              aria-label={t('Copy code snippet')}
            >
              <span>{t('Copy code')}</span>
            </CopyButton>
          </div>

          <pre className='code-body'>
            <code>
              {sample.lines.map((line, linePos) => (
                <Fragment key={line.id}>
                  {line.tokens.map((tok) => {
                    const className = getTokenClassName(tok.kind)
                    if (!className) {
                      return <Fragment key={tok.id}>{tok.text}</Fragment>
                    }
                    return (
                      <span key={tok.id} className={className}>
                        {tok.text}
                      </span>
                    )
                  })}
                  {linePos < sample.lines.length - 1 ? '\n' : null}
                </Fragment>
              ))}
            </code>
          </pre>

          <div className='code-foot'>
            <span>{sample.endpoint}</span>
            <span className='code-status'>{sample.status}</span>
          </div>
        </div>
      </div>

      <div className='wrap'>
        <div
          className='clients-shelf reveal'
          aria-label={t('Compatible AI harnesses and clients')}
        >
          <div className='clients-shelf-head'>
            <span className='clients-shelf-title'>
              {t(
                'Native compatibility with leading AI harnesses, IDEs & desktop clients'
              )}
            </span>
            <span className='clients-shelf-note'>
              {t('Plug-and-play across CLI agents, AI IDEs & chat workspaces')}
            </span>
          </div>

          <div className='clients-grid'>
            {ECOSYSTEM_CLIENTS.map((client) => (
              <div className='client-card' key={client.id}>
                <span className='client-icon' aria-hidden='true'>
                  {getLobeIcon(client.iconName, 22)}
                </span>
                <span className='client-meta'>
                  <strong>{client.label}</strong>
                  <span>{t(client.subtitleKey)}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
