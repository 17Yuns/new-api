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
import { useCallback, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { useTheme } from '@/context/theme-provider'

import type { TopNavLink } from '../types'
import { PublicHeader, type PublicHeaderProps } from './public-header'

type PublicLayoutProps = {
  children: React.ReactNode
  showMainContainer?: boolean
  navContent?: React.ReactNode
  headerProps?: Omit<PublicHeaderProps, 'navContent'>
  navLinks?: TopNavLink[]
  showThemeSwitch?: boolean
  showAuthButtons?: boolean
  showNotifications?: boolean
  logo?: React.ReactNode
  siteName?: string
}

export function PublicLayout(props: PublicLayoutProps) {
  return (
    <div className='bg-background text-foreground relative min-h-svh overflow-x-clip'>
      <PublicHeader
        navContent={props.navContent}
        navLinks={props.navLinks}
        showThemeSwitch={props.showThemeSwitch}
        showAuthButtons={props.showAuthButtons}
        showNotifications={props.showNotifications}
        logo={props.logo}
        siteName={props.siteName}
        {...props.headerProps}
      />

      {props.showMainContainer !== false ? (
        <main className='container px-4 py-6 pt-20 md:px-4'>
          {props.children}
        </main>
      ) : (
        props.children
      )}
    </div>
  )
}

// URL pages scroll inside the sandbox, outside the header's window scroll listener.
export function PublicPageFrame(props: {
  src: string
  title: string
  home?: boolean
  trustedOrigin?: string
}) {
  const page =
    props.trustedOrigin && URL.canParse(props.src)
      ? new URL(props.src)
      : undefined
  const trustedOrigin =
    props.home &&
    page &&
    !page.username &&
    !page.password &&
    page.origin === props.trustedOrigin &&
    page.hostname !== window.location.hostname &&
    /^https:\/\/[a-z0-9][a-z0-9.-]*[a-z0-9](:\d+)?$/.test(page.origin)
      ? page.origin
      : undefined
  const { i18n } = useTranslation()
  const { resolvedTheme } = useTheme()
  const frame = useRef<HTMLIFrameElement>(null)
  const retries = useRef<number[]>([])
  const stopRetries = useCallback(() => {
    for (const id of retries.current) window.clearTimeout(id)
    retries.current = []
  }, [])
  const sendPreferences = useCallback(() => {
    // An opaque sandbox requires '*'. Keep this message limited to public preferences.
    frame.current?.contentWindow?.postMessage(
      { lang: i18n.language, themeMode: resolvedTheme },
      trustedOrigin ?? '*'
    )
  }, [i18n.language, resolvedTheme, trustedOrigin])
  const sync = useCallback(() => {
    stopRetries()
    sendPreferences()
    // Older pages install their listeners after load and have no ready signal.
    retries.current = [250, 1000, 3000, 6000].map((delay) =>
      window.setTimeout(sendPreferences, delay)
    )
  }, [sendPreferences, stopRetries])

  const wrapper = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (
        !frame.current?.contentWindow ||
        event.source !== frame.current.contentWindow ||
        (trustedOrigin && event.origin !== trustedOrigin)
      ) {
        return
      }
      const type =
        typeof event.data === 'string' ? event.data : event.data?.type
      if (type === 'newapi:custom-home:ready') {
        stopRetries()
        sendPreferences()
      } else if (type === 'newapi:custom-home:ack') {
        stopRetries()
      }
    }
    window.addEventListener('message', receive)
    const outer = wrapper.current
    let parent: Window | null = null
    let mountedChild: HTMLIFrameElement | null = null
    const mount = () => {
      if (!outer || !trustedOrigin) return
      const doc = outer.contentDocument
      const child = doc?.querySelector('iframe')
      if (!child || child === mountedChild) return
      mountedChild?.removeEventListener('load', sync)
      mountedChild = child
      parent?.removeEventListener('message', receive)
      parent = outer.contentWindow
      parent?.addEventListener('message', receive)
      frame.current = child
      child.title = props.title
      child.addEventListener('load', sync)
      if (child.getAttribute('src') !== props.src) child.src = props.src
    }
    outer?.addEventListener('load', mount)
    mount()
    sync()
    return () => {
      window.removeEventListener('message', receive)
      outer?.removeEventListener('load', mount)
      parent?.removeEventListener('message', receive)
      mountedChild?.removeEventListener('load', sync)
      if (mountedChild && frame.current === mountedChild) frame.current = null
      stopRetries()
    }
  }, [
    props.src,
    props.title,
    trustedOrigin,
    sync,
    stopRetries,
    sendPreferences,
  ])

  // Pin frame navigation (including redirects) to the approved origin. Never
  // interpolate the URL, path or title into HTML. Only the validated origin
  // enters the CSP. The enclosing document cannot execute scripts.
  const wrapperDocument = trustedOrigin
    ? `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${trustedOrigin}; style-src 'unsafe-inline'; base-uri 'none'"><style>body{margin:0}iframe{display:block;border:0;width:100%;height:100vh}</style><iframe referrerpolicy="no-referrer" sandbox="allow-forms allow-popups allow-scripts allow-same-origin allow-top-navigation-by-user-activation"></iframe>`
    : undefined

  // Storage is enabled only inside the CSP wrapper. The application can
  // read that static wrapper, never the external page inside it.
  const permissions = ['allow-forms', 'allow-popups', 'allow-scripts']
  if (props.home) permissions.push('allow-top-navigation-by-user-activation')
  if (wrapperDocument) permissions.push('allow-same-origin')
  else permissions.push('allow-popups-to-escape-sandbox')

  return (
    <PublicLayout showMainContainer={false} headerProps={{ compact: true }}>
      <iframe
        key={trustedOrigin ?? 'isolated'}
        ref={wrapperDocument ? wrapper : frame}
        srcDoc={wrapperDocument}
        src={wrapperDocument ? undefined : props.src}
        className={
          props.home
            ? 'block h-screen w-full border-none'
            : 'block h-[calc(100vh-3.5rem)] w-full border-0'
        }
        title={props.title}
        sandbox={permissions.join(' ')}
        referrerPolicy='no-referrer'
        onLoad={wrapperDocument ? undefined : sync}
      />
    </PublicLayout>
  )
}
