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
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { getLobeIcon } from '@/lib/lobe-icon'

import { STUDIO_COLUMNS, STUDIO_SCENARIOS } from '../../lib/home-data'

type ParsedBlock =
  | { id: string; kind: 'paragraph'; text: string }
  | { id: string; kind: 'code'; code: string }
  | { id: string; kind: 'list'; items: { id: string; text: string }[] }

function parseAnswerBlocks(raw: string): ParsedBlock[] {
  const blocks: ParsedBlock[] = []
  const parts = raw.split('```')
  let blockSeq = 0

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    if (part === undefined) continue
    if (i % 2 === 1) {
      blocks.push({
        id: `code-${blockSeq++}`,
        kind: 'code',
        code: part.replaceAll(/^\n|\n$/g, ''),
      })
      continue
    }

    const segments = part.split(/\n{2,}/)
    for (const seg of segments) {
      const trimmed = seg.trim()
      if (!trimmed) continue
      const lines = trimmed.split('\n')
      if (lines.every((line) => line.trim().startsWith('- '))) {
        const listId = `list-${blockSeq++}`
        blocks.push({
          id: listId,
          kind: 'list',
          items: lines.map((line, itemSeq) => ({
            id: `${listId}-item-${itemSeq}`,
            text: line.trim().slice(2),
          })),
        })
      } else {
        blocks.push({
          id: `para-${blockSeq++}`,
          kind: 'paragraph',
          text: trimmed,
        })
      }
    }
  }

  return blocks
}

export function ModelStudioSection() {
  const { i18n, t } = useTranslation()
  const [scenarioIdx, setScenarioIdx] = useState(0)
  const [isStreaming, setIsStreaming] = useState(false)
  const [charCounts, setCharCounts] = useState<[number, number, number] | null>(
    null
  )
  const rafRef = useRef(0)

  const activeLang = i18n.resolvedLanguage ?? i18n.language
  const isZhLocale = /^zh/i.test(activeLang)

  const scenario = STUDIO_SCENARIOS[scenarioIdx] ?? STUDIO_SCENARIOS[0]
  const resolvedAnswers = useMemo(
    () =>
      scenario
        ? ([
            t(scenario.answers[0].textKey),
            t(scenario.answers[1].textKey),
            t(scenario.answers[2].textKey),
          ] as const)
        : (['', '', ''] as const),
    [scenario, t]
  )

  const stopStream = useCallback(() => {
    cancelAnimationFrame(rafRef.current)
    rafRef.current = 0
    setIsStreaming(false)
    setCharCounts(null)
  }, [])

  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current)
    }
  }, [])

  const handleSelectScenario = (index: number) => {
    stopStream()
    setScenarioIdx(index)
  }

  const handleReplayStream = () => {
    if (!scenario) return
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (reduced) {
      stopStream()
      return
    }

    cancelAnimationFrame(rafRef.current)
    setIsStreaming(true)
    setCharCounts([0, 0, 0])

    const startTime = performance.now()
    const lengths = [
      resolvedAnswers[0].length,
      resolvedAnswers[1].length,
      resolvedAnswers[2].length,
    ] as const

    const step = (now: number) => {
      const elapsed = now - startTime
      const next: [number, number, number] = [0, 0, 0]
      let allDone = true

      for (let i = 0; i < 3; i++) {
        const answer = scenario.answers[i]
        const total = lengths[i] ?? 0
        if (!answer) continue
        const sinceStart = elapsed - answer.delayMs
        if (sinceStart <= 0) {
          next[i] = 0
          allDone = false
        } else {
          const count = Math.min(
            total,
            Math.floor((sinceStart / 1000) * answer.cps)
          )
          next[i] = count
          if (count < total) {
            allDone = false
          }
        }
      }

      if (allDone) {
        rafRef.current = 0
        setIsStreaming(false)
        setCharCounts(null)
        return
      }

      setCharCounts(next)
      rafRef.current = requestAnimationFrame(step)
    }

    rafRef.current = requestAnimationFrame(step)
  }

  if (!scenario) return null

  return (
    <section id='reader' data-home-section='' aria-labelledby='compareTitle'>
      <div className='sheet'>
        <div className='studio-head reveal'>
          <div className='chapter'>
            <div className='eyebrow'>
              <svg viewBox='0 0 24 24' aria-hidden='true'>
                <path d='M12 2Q12.5 11 21 12Q12.5 13 12 22Q11.5 13 3 12Q11.5 11 12 2Z' />
              </svg>
              <span>{t('Side-by-side comparison')}</span>
            </div>

            <h2 id='compareTitle'>
              {isZhLocale ? (
                <>
                  用同一段代码，<span>听听不同模型怎么答。</span>
                </>
              ) : (
                <>
                  {t('One snippet,')}{' '}
                  <span>{t('see how each model responds.')}</span>
                </>
              )}
            </h2>
          </div>

          <div
            className='studio-tabs'
            role='group'
            aria-label={t('Switch comparison scenario')}
          >
            {STUDIO_SCENARIOS.map((item, idx) => (
              <button
                key={item.id}
                type='button'
                className='studio-tab'
                aria-pressed={scenarioIdx === idx}
                onClick={() => handleSelectScenario(idx)}
              >
                <i>{item.indexLabel}</i>
                <span>{t(item.titleKey)}</span>
              </button>
            ))}
          </div>
        </div>

        <div className='studio-frame reveal' aria-live='polite'>
          <div className='studio-prompt-bar'>
            <div className='studio-prompt-main'>
              <span className='studio-prompt-tag'>Prompt</span>
              <span className='studio-prompt-text'>
                {t(scenario.promptKey)}
              </span>
            </div>

            <div className='studio-prompt-controls'>
              <span className='studio-parallel-badge'>
                {t('3 Models · Parallel')}
              </span>
              <button
                type='button'
                className={`studio-replay-btn${isStreaming ? ' running' : ''}`}
                onClick={handleReplayStream}
              >
                <svg viewBox='0 0 24 24' aria-hidden='true'>
                  <polygon
                    points='6 4 20 12 6 20 6 4'
                    fill='currentColor'
                    stroke='none'
                  />
                </svg>
                <span>
                  {isStreaming ? t('Streaming…') : t('Replay stream')}
                </span>
              </button>
            </div>
          </div>

          <div className='studio-cols'>
            {STUDIO_COLUMNS.map((col, colIndex) => {
              const answer = scenario.answers[colIndex]
              const fullText = resolvedAnswers[colIndex] ?? ''
              if (!answer) return null

              const visibleCount = charCounts
                ? (charCounts[colIndex] ?? 0)
                : null
              const colStreaming =
                visibleCount !== null && visibleCount < fullText.length
              const displayText =
                visibleCount !== null
                  ? fullText.slice(0, visibleCount)
                  : fullText
              const blocks = parseAnswerBlocks(displayText)
              const hasStarted = visibleCount === null || visibleCount > 0

              let ttftLabel = `TTFT ${answer.ttft}`
              if (colStreaming) {
                ttftLabel = hasStarted
                  ? t('Streaming…')
                  : t('Waiting for first token…')
              }

              return (
                <article
                  key={col.id}
                  className={`studio-col accent-${col.accent}${colStreaming ? ' is-streaming' : ''}`}
                >
                  <header className='studio-col-head'>
                    <div className='studio-model-brand'>
                      <span className='studio-model-icon' aria-hidden='true'>
                        {getLobeIcon(col.iconName, 20)}
                      </span>
                      <div className='studio-model-titles'>
                        <h3>{col.name}</h3>
                        <span>{col.modelId}</span>
                      </div>
                    </div>
                    <span className='studio-proto-pill'>{col.protocol}</span>
                  </header>

                  <div className='studio-col-body'>
                    {blocks.length === 0 && colStreaming ? (
                      <p>
                        <span className='stream-caret' aria-hidden='true' />
                      </p>
                    ) : null}

                    {blocks.map((block, blockPos) => {
                      const isLastBlock =
                        colStreaming && blockPos === blocks.length - 1
                      if (block.kind === 'code') {
                        return (
                          <pre key={block.id}>
                            <code>
                              {block.code}
                              {isLastBlock ? (
                                <span
                                  className='stream-caret'
                                  aria-hidden='true'
                                />
                              ) : null}
                            </code>
                          </pre>
                        )
                      }
                      if (block.kind === 'list') {
                        return (
                          <ul key={block.id} className='resp-list'>
                            {block.items.map((item, itemPos) => (
                              <li key={item.id}>
                                {item.text}
                                {isLastBlock &&
                                itemPos === block.items.length - 1 ? (
                                  <span
                                    className='stream-caret'
                                    aria-hidden='true'
                                  />
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        )
                      }
                      return (
                        <p key={block.id}>
                          {block.text}
                          {isLastBlock ? (
                            <span className='stream-caret' aria-hidden='true' />
                          ) : null}
                        </p>
                      )
                    })}
                  </div>

                  <footer className='studio-col-foot'>
                    <span className='studio-ttft'>
                      <i />
                      <span>{ttftLabel}</span>
                    </span>
                    <span className='studio-metrics-right'>
                      <span>{answer.speed}</span>
                      <span>{answer.cost}</span>
                    </span>
                  </footer>
                </article>
              )
            })}
          </div>
        </div>

        <div className='studio-meta-foot reveal'>
          <span>
            {t(
              'Curated local routing showcase · live latency and pricing reflect upstream channels'
            )}
          </span>
          <Link to='/pricing'>
            <span>{t('View all models & live pricing')}</span>
            <ArrowRight aria-hidden='true' />
          </Link>
        </div>
      </div>
    </section>
  )
}
