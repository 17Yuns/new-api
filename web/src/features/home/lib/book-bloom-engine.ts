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
import { createBloom, type BloomScene } from './book-bloom-scene'

const FIRST_VERSE_STARTS = [0, 0.065, 0.135, 0.79, 0.865, 0.94] as const
const SECOND_VERSE_STARTS = [1.02, 1.1, 2.02, 2.135] as const
const LETTER_DURATION = 0.45
const LINE_DURATION = 0.4
const SUBTITLE_START =
  (SECOND_VERSE_STARTS.at(-1) ?? 2.135) + LETTER_DURATION + 0.08
const PEN_TIMES: ReadonlyArray<readonly [number, number]> = [
  [0.26, 0.44],
  [0.58, 0.14],
  [0.68, 0.22],
  [0.86, 0.13],
  [1.19, 0.47],
  [1.55, 0.44],
  [1.9, 0.14],
  [2.0, 0.2],
  [2.17, 0.13],
]

function unit(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function fraction(time: number, start: number, end: number): number {
  return unit((time - start) / (end - start))
}

function smooth(value: number): number {
  return value * value * (3 - 2 * value)
}

function easeOutCubic(value: number): number {
  return 1 - (1 - value) ** 3
}

function restElement(node: HTMLElement): void {
  node.style.removeProperty('opacity')
  node.style.removeProperty('transform')
  node.style.removeProperty('clip-path')
}

function revealLine(node: HTMLElement, phase: number, height: number): void {
  if (phase >= 1) {
    restElement(node)
    return
  }
  node.style.opacity = String(smooth(phase))
  node.style.transform = `translate3d(0,${(height * (1 - easeOutCubic(phase))).toFixed(2)}px,0)`
}

export interface MountBookBloomOptions {
  canvas: HTMLCanvasElement
  hero: HTMLElement
  onSubtitleComplete?: () => void
}

export function mountBookBloom(options: MountBookBloomOptions): () => void {
  const { canvas, hero, onSubtitleComplete } = options
  const motion =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null
  const isReducedMotion = () => Boolean(motion?.matches)

  let paint: BloomScene['render'] | null = null
  let grain: BloomScene['grain'] | null = null
  let paused = isReducedMotion()
  let elapsed = paused ? 7.1 : 0
  let finished = false
  let finishedBody = false
  let subtitleNotified = false
  let visible = true
  let previous: number | null = null
  let rafId = 0
  let disposed = false

  const words = [...hero.querySelectorAll<HTMLElement>('h1 .verse')]
  const firstVerse = words[0]
  const secondVerse = words[1]
  const firstLetters = firstVerse
    ? [...firstVerse.querySelectorAll<HTMLElement>('.letter')]
    : []
  const secondLetters = secondVerse
    ? [...secondVerse.querySelectorAll<HTMLElement>('.letter')]
    : []
  const lines = [...hero.querySelectorAll<HTMLElement>('.line-in')]
  const strokes = [...hero.querySelectorAll<SVGElement>('.nib')]
  const spark = hero.querySelector<SVGElement>('.spark')
  const ink = [...hero.querySelectorAll<SVGElement>('.swash')]

  const notifySubtitleComplete = () => {
    if (subtitleNotified) return
    subtitleNotified = true
    onSubtitleComplete?.()
  }

  const displayTitle = (rawTime: number) => {
    if (finished) return
    const time = isReducedMotion() ? 7 : rawTime

    if (!finishedBody) {
      if (firstVerse) {
        const approach = fraction(time, 0.045, 0.68)
        const impact = fraction(time, 0.68, 0.98)
        const settle =
          2.1 * Math.sin(impact * Math.PI * 2) * Math.pow(1 - impact, 1.75)
        const downward = -0.32 * (1 - approach) ** 2
        if (time >= 0.98) {
          restElement(firstVerse)
        } else {
          firstVerse.style.transform = `translate3d(0,calc(${downward.toFixed(4)}em + ${settle.toFixed(2)}px),0)`
        }
      }

      firstLetters.forEach((letter, index) => {
        const start =
          firstLetters.length === FIRST_VERSE_STARTS.length
            ? (FIRST_VERSE_STARTS[index] ?? 0)
            : index * 0.14
        const phase = fraction(time, start, start + 0.36)
        if (phase === 1) {
          restElement(letter)
          return
        }
        letter.style.opacity = String(smooth(unit(phase * 1.23)))
        const offset = 1 - easeOutCubic(phase)
        letter.style.transform = `translate3d(0,${(-0.135 * offset).toFixed(4)}em,0) rotate(${(-2.8 * offset).toFixed(3)}deg)`
      })

      secondLetters.forEach((letter, index) => {
        const start =
          secondLetters.length === SECOND_VERSE_STARTS.length
            ? (SECOND_VERSE_STARTS[index] ?? 1.02)
            : 1.02 + index * 0.35
        const phase = fraction(time, start, start + LETTER_DURATION)
        if (phase === 1) {
          restElement(letter)
          return
        }
        const offset = 1 - easeOutCubic(phase)
        letter.style.opacity = String(smooth(unit(phase * 1.55)))
        letter.style.transform = `translate3d(0,${(0.34 * offset).toFixed(4)}em,0) rotate(${(3 * offset).toFixed(2)}deg)`
        letter.style.clipPath = `inset(-6% -10% ${(103 * offset - 4).toFixed(2)}% -10%)`
      })

      strokes.forEach((stroke, index) => {
        const timing = PEN_TIMES[index]
        if (!timing) return
        const [start, duration] = timing
        const progress = fraction(time, start, start + duration)
        stroke.style.opacity = progress ? '1' : '0'
        stroke.style.strokeDashoffset = String(1.06 * (1 - progress))
      })

      if (spark) {
        const glint = fraction(time, 0.75, 1.26)
        spark.style.transform = `scale(${easeOutCubic(glint) + 0.15 * Math.sin(Math.PI * glint)})`
      }

      lines.forEach((line, index) => {
        const start = SUBTITLE_START + index * LINE_DURATION
        revealLine(line, fraction(time, start, start + LINE_DURATION), 7)
      })

      if (time >= SUBTITLE_START + lines.length * LINE_DURATION) {
        finishedBody = true
        notifySubtitleComplete()
      }
    }

    const brushProgress = fraction(time, 4.955, 5.81)
    const brushAmount =
      (1 - (1 - brushProgress) ** 2.1) * 0.72 + smooth(brushProgress) * 0.28
    ink.forEach((path) => {
      path.style.strokeDashoffset = ((1 - brushAmount) * 1.005).toFixed(4)
    })

    if (time >= 5.81) {
      finished = true
      notifySubtitleComplete()
    }
  }

  const refresh = () => {
    displayTitle(elapsed)
    if (paint) {
      paint(elapsed)
    }
    let phase = 'breeze'
    if (elapsed < 0.68) phase = 'fall'
    else if (elapsed < 1.04) phase = 'land'
    else if (elapsed < 2.6) phase = 'open'
    else if (elapsed < 6.6) phase = 'bloom'
    canvas.dataset.phase = phase
  }

  const canRenderCanvas =
    typeof Path2D !== 'undefined' &&
    typeof canvas.getContext === 'function' &&
    Boolean(canvas.getContext('2d'))

  const tick = (ms: number) => {
    rafId = 0
    if (disposed || document.hidden || !visible) return

    if (!paint && canRenderCanvas) {
      const scene = createBloom(
        canvas,
        (width: number, height: number) => {
          const offscreen = document.createElement('canvas')
          offscreen.width = width
          offscreen.height = height
          return offscreen
        },
        Path2D
      ) as BloomScene
      paint = scene.render
      grain = scene.grain
      if (paused) refresh()
    } else if (grain) {
      const deadline = performance.now() + 4
      do {
        if (grain.next().done) {
          grain = null
          break
        }
      } while (performance.now() < deadline)
      if (!grain && paused) refresh()
    }

    if (paused && !grain) return

    if (!paused && (previous === null || ms - previous >= 30)) {
      if (previous !== null) {
        elapsed += Math.min(0.1, (ms - previous) / 1000)
      }
      previous = ms
      refresh()
    }

    rafId = requestAnimationFrame(tick)
  }

  const update = () => {
    if (disposed) return
    cancelAnimationFrame(rafId)
    rafId = 0
    previous = null
    if (visible && (!paint || grain || !paused) && !document.hidden) {
      rafId = requestAnimationFrame(tick)
    }
  }

  const onMotionChange = (event: MediaQueryListEvent) => {
    paused = event.matches
    if (paused) {
      elapsed = 7.1
    }
    refresh()
    update()
  }

  motion?.addEventListener('change', onMotionChange)
  document.addEventListener('visibilitychange', update)

  let io: IntersectionObserver | null = null
  if (typeof IntersectionObserver !== 'undefined') {
    io = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting)
      update()
    })
    io.observe(hero)
  }

  let ro: ResizeObserver | null = null
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width
      if (!width) return
      const next = Math.min(
        1476,
        Math.max(
          738,
          Math.round(width * Math.min(window.devicePixelRatio || 1, 2))
        )
      )
      if (canvas.width !== next) {
        canvas.width = next
        canvas.height = Math.round((next * 667) / 738)
        refresh()
      }
    })
    ro.observe(canvas)
  }

  refresh()
  if (paused || !canRenderCanvas) {
    displayTitle(7.1)
    notifySubtitleComplete()
  }
  update()

  return () => {
    disposed = true
    cancelAnimationFrame(rafId)
    motion?.removeEventListener('change', onMotionChange)
    document.removeEventListener('visibilitychange', update)
    io?.disconnect()
    ro?.disconnect()
  }
}
