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
import { Link, useNavigate } from '@tanstack/react-router'
import { User } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from 'react'
import { useTranslation } from 'react-i18next'

import { BrandMark } from '@/components/brand-mark'
import { Dialog } from '@/components/dialog'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { useStatus } from '@/hooks/use-status'
import { getUserAvatarFallback, getUserAvatarStyle } from '@/lib/avatar'
import { parseHeaderNavModulesFromStatus } from '@/lib/nav-modules'
import type { AuthUser } from '@/stores/auth-store'

const DEFAULT_DOCS_URL = 'https://docs.newapi.pro'
const AUTH_PROMPT_SECONDS = 5

interface HomeNavLinkItem {
  id: string
  label: string
  href: string
  external?: boolean
  requiresAuth?: boolean
}

interface AuthPromptTarget {
  title: string
  href: string
}

export interface HomeHeaderProps {
  brandName: string
  logo?: string
  isAuthenticated: boolean
  user: AuthUser | null
}

export function HomeHeader(props: HomeHeaderProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { status } = useStatus()

  const headerRef = useRef<HTMLDivElement>(null)
  const progressBarRef = useRef<HTMLSpanElement>(null)
  const quickRef = useRef<HTMLDivElement>(null)

  const [menuOpen, setMenuOpen] = useState(false)
  const [authPromptTarget, setAuthPromptTarget] =
    useState<AuthPromptTarget | null>(null)
  const [authPromptSecondsLeft, setAuthPromptSecondsLeft] =
    useState(AUTH_PROMPT_SECONDS)

  const navLinks = useMemo<HomeNavLinkItem[]>(() => {
    const modules = parseHeaderNavModulesFromStatus(
      status as Record<string, unknown> | null
    )
    const docsLink =
      typeof status?.docs_link === 'string' && status.docs_link.trim() !== ''
        ? status.docs_link.trim()
        : DEFAULT_DOCS_URL

    const items: HomeNavLinkItem[] = []
    if (modules.pricing.enabled) {
      items.push({
        id: 'pricing',
        label: t('Models & Pricing'),
        href: '/pricing',
        requiresAuth: modules.pricing.requireAuth && !props.isAuthenticated,
      })
    }
    if (modules.rankings.enabled) {
      items.push({
        id: 'rankings',
        label: t('Rankings'),
        href: '/rankings',
        requiresAuth: modules.rankings.requireAuth && !props.isAuthenticated,
      })
    }
    if (modules.docs !== false) {
      items.push({
        id: 'docs',
        label: t('Developer Docs'),
        href: docsLink,
        external: true,
      })
    }
    if (modules.about !== false) {
      items.push({
        id: 'about',
        label: t('About'),
        href: '/about',
      })
    }
    return items
  }, [props.isAuthenticated, status, t])

  useEffect(() => {
    let rafId = 0

    const updateHeaderState = () => {
      rafId = 0
      const headerEl = headerRef.current
      if (!headerEl) return
      const scrollY = window.scrollY
      headerEl.classList.toggle('scrolled', scrollY > 18)

      const barEl = progressBarRef.current
      if (barEl) {
        const scrollable =
          document.documentElement.scrollHeight - window.innerHeight
        const progress =
          scrollable > 0 ? Math.min(1, Math.max(0, scrollY / scrollable)) : 0
        barEl.style.transform = `scaleX(${progress.toFixed(4)})`
      }
    }

    const scheduleUpdate = () => {
      if (!rafId) {
        rafId = requestAnimationFrame(updateHeaderState)
      }
    }

    window.addEventListener('scroll', scheduleUpdate, { passive: true })
    window.addEventListener('resize', scheduleUpdate, { passive: true })
    updateHeaderState()

    return () => {
      cancelAnimationFrame(rafId)
      window.removeEventListener('scroll', scheduleUpdate)
      window.removeEventListener('resize', scheduleUpdate)
    }
  }, [])

  useEffect(() => {
    if (!menuOpen) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false)
      }
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (
        quickRef.current &&
        event.target instanceof Node &&
        !quickRef.current.contains(event.target)
      ) {
        setMenuOpen(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('pointerdown', handlePointerDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('pointerdown', handlePointerDown)
    }
  }, [menuOpen])

  useEffect(() => {
    if (!authPromptTarget) return

    const intervalId = window.setInterval(() => {
      setAuthPromptSecondsLeft((seconds) => Math.max(seconds - 1, 0))
    }, 1000)

    const timeoutId = window.setTimeout(() => {
      const redirect = authPromptTarget.href
      setAuthPromptTarget(null)
      navigate({ to: '/sign-in', search: { redirect } })
    }, AUTH_PROMPT_SECONDS * 1000)

    return () => {
      window.clearInterval(intervalId)
      window.clearTimeout(timeoutId)
    }
  }, [authPromptTarget, navigate])

  const closeAuthPrompt = useCallback(() => {
    setAuthPromptTarget(null)
    setAuthPromptSecondsLeft(AUTH_PROMPT_SECONDS)
  }, [])

  const navigateToSignIn = useCallback(() => {
    const redirect = authPromptTarget?.href || '/'
    setAuthPromptTarget(null)
    navigate({ to: '/sign-in', search: { redirect } })
  }, [authPromptTarget?.href, navigate])

  const handleLinkClick = useCallback(
    (
      event: MouseEvent<HTMLAnchorElement>,
      item: HomeNavLinkItem,
      closeMenu = false
    ) => {
      if (closeMenu) {
        setMenuOpen(false)
      }
      if (item.requiresAuth) {
        event.preventDefault()
        setAuthPromptSecondsLeft(AUTH_PROMPT_SECONDS)
        setAuthPromptTarget({
          title: item.label,
          href: item.href,
        })
      }
    },
    []
  )

  const handleBrandClick = useCallback(() => {
    setMenuOpen(false)
    if (typeof window !== 'undefined' && window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }, [])

  const userDisplayName =
    props.user?.display_name || props.user?.username || 'U'
  const avatarStyle = useMemo(
    () => getUserAvatarStyle(userDisplayName),
    [userDisplayName]
  )
  const avatarInitial = getUserAvatarFallback(userDisplayName)

  const renderNavAnchor = (item: HomeNavLinkItem, closeMenu = false) => {
    if (item.external) {
      return (
        <a
          key={item.id}
          href={item.href}
          target='_blank'
          rel='noopener noreferrer'
          onClick={(event) => handleLinkClick(event, item, closeMenu)}
        >
          {item.label}
        </a>
      )
    }
    return (
      <Link
        key={item.id}
        to={item.href}
        onClick={(event) => handleLinkClick(event, item, closeMenu)}
      >
        {item.label}
      </Link>
    )
  }

  return (
    <>
      <div className='site-header' ref={headerRef}>
        <header className='wrap'>
          <Link
            to='/'
            className='brand'
            aria-label={t('{{brand}} Home', { brand: props.brandName })}
            title={t('Back to home')}
            onClick={handleBrandClick}
          >
            <BrandMark
              logo={props.logo}
              size={30}
              className='brand-icon'
              decorative
            />
            <span>{props.brandName}</span>
          </Link>

          <div className='cluster'>
            <nav aria-label={t('Site navigation')}>
              {navLinks.map((item) => renderNavAnchor(item))}
            </nav>

            <div className='auth'>
              {props.isAuthenticated ? (
                <Link to='/dashboard' className='sign is-authed'>
                  <Avatar size='sm' className='auth-avatar'>
                    <AvatarFallback
                      style={avatarStyle}
                      className='text-[11px] font-semibold'
                    >
                      {avatarInitial}
                    </AvatarFallback>
                  </Avatar>
                  <span>{t('Console')}</span>
                </Link>
              ) : (
                <Link to='/sign-in' className='sign'>
                  <span className='auth-avatar' aria-hidden='true'>
                    <User />
                  </span>
                  <span>{t('Sign in / Sign up')}</span>
                </Link>
              )}
            </div>

            <div className='home-quick' ref={quickRef}>
              <button
                type='button'
                className='home-menu-btn'
                aria-controls='homeQuickMenu'
                aria-expanded={menuOpen}
                aria-label={t('Toggle navigation menu')}
                onClick={() => setMenuOpen((prev) => !prev)}
              >
                <svg
                  className='home-icon'
                  viewBox='0 0 24 24'
                  aria-hidden='true'
                >
                  <path d='M3 9h18' />
                  <path d='M3 15h18' />
                </svg>
              </button>

              {menuOpen ? (
                <div id='homeQuickMenu' className='home-quick-menu'>
                  {navLinks.map((item) => renderNavAnchor(item, true))}
                </div>
              ) : null}
            </div>
          </div>

          <div className='nav-progress' aria-hidden='true'>
            <span className='nav-progress-bar' ref={progressBarRef} />
          </div>
        </header>
      </div>

      <Dialog
        open={Boolean(authPromptTarget)}
        onOpenChange={(open) => {
          if (!open) {
            closeAuthPrompt()
          }
        }}
        title={t('Sign in required')}
        description={t('Please sign in to view {{module}}.', {
          module: authPromptTarget?.title || '',
        })}
        contentClassName='sm:max-w-md'
        contentHeight='auto'
        footer={
          <>
            <Button type='button' variant='outline' onClick={closeAuthPrompt}>
              {t('Cancel')}
            </Button>
            <Button type='button' onClick={navigateToSignIn}>
              {t('Sign in now')}
            </Button>
          </>
        }
      >
        <div className='bg-muted/40 text-muted-foreground rounded-lg px-3 py-2 text-sm'>
          {t('Redirecting to sign in in {{seconds}} seconds.', {
            seconds: authPromptSecondsLeft,
          })}
        </div>
      </Dialog>
    </>
  )
}
