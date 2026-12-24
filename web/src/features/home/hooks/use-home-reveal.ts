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
import { useEffect, type RefObject } from 'react'

/**
 * Progressively reveals `.reveal` elements within the homepage root as they
 * enter the viewport, detaching listeners once all elements are visible.
 */
export function useHomeReveal(
  rootRef: RefObject<HTMLElement | null>,
  active: boolean
): void {
  useEffect(() => {
    if (!active) return
    const root = rootRef.current
    if (!root) return

    const targets = [...root.querySelectorAll<HTMLElement>('.reveal')]
    if (targets.length === 0) return

    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (prefersReduced || typeof IntersectionObserver === 'undefined') {
      for (const el of targets) {
        el.classList.add('in')
      }
      return
    }

    const pending = new Set<HTMLElement>(targets)
    let rafId = 0

    const revealVisible = () => {
      rafId = 0
      if (pending.size === 0) return
      const limit = window.innerHeight + 120
      for (const el of pending) {
        const rect = el.getBoundingClientRect()
        if (rect.height > 0 && rect.top < limit) {
          el.classList.add('in')
          pending.delete(el)
        }
      }
      if (pending.size === 0) {
        window.removeEventListener('scroll', scheduleReveal)
      }
    }

    const scheduleReveal = () => {
      if (!rafId && pending.size > 0) {
        rafId = requestAnimationFrame(revealVisible)
      }
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const target = entry.target as HTMLElement
            target.classList.add('in')
            pending.delete(target)
            observer.unobserve(target)
          }
        }
        if (pending.size === 0) {
          window.removeEventListener('scroll', scheduleReveal)
        }
      },
      { rootMargin: '160px 0px 100px 0px', threshold: 0.01 }
    )

    for (const el of pending) {
      observer.observe(el)
    }
    window.addEventListener('scroll', scheduleReveal, { passive: true })
    scheduleReveal()

    return () => {
      cancelAnimationFrame(rafId)
      observer.disconnect()
      window.removeEventListener('scroll', scheduleReveal)
    }
  }, [rootRef, active])
}
