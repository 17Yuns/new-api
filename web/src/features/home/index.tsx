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
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { PublicLayout, PublicPageFrame } from '@/components/layout'
import { RichContent } from '@/components/rich-content'
import { Button } from '@/components/ui/button'
import { useNotifications } from '@/hooks/use-notifications'
import { useSystemConfig } from '@/hooks/use-system-config'
import { DEFAULT_SYSTEM_NAME } from '@/lib/constants'
import { isLikelyHtml } from '@/lib/content-format'
import { useAuthStore } from '@/stores/auth-store'
import { useNotificationStore } from '@/stores/notification-store'

import {
  ClosingCtaSection,
  HeroSection,
  HomeFooter,
  HomeHeader,
  ModelStudioSection,
  OnboardingSection,
  ProtocolShowcaseSection,
  ValueBentoSection,
} from './components'
import { useHomePageContent, useHomeReveal } from './hooks'

import './styles/home.css'

function HomeNotice() {
  const { t } = useTranslation()
  const { notice } = useNotifications()
  const { isNoticeClosed, markNoticeRead, setClosedUntilDate } =
    useNotificationStore()
  const [dismissed, setDismissed] = useState('')
  const open = !!notice && notice !== dismissed && !isNoticeClosed()
  useEffect(() => {
    if (open) markNoticeRead(notice)
  }, [open, notice, markNoticeRead])
  if (!notice) return null
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setDismissed(notice)
      }}
      title={t('System Notice')}
      footer={
        <>
          <Button
            variant='outline'
            onClick={() => setClosedUntilDate(new Date().toDateString())}
          >
            {t('Close Today')}
          </Button>
          <Button onClick={() => setDismissed(notice)}>{t('Close')}</Button>
        </>
      }
    >
      <RichContent breaks content={notice} />
    </Dialog>
  )
}

export function Home() {
  return (
    <>
      <HomeContent />
      <HomeNotice />
    </>
  )
}

function HomeContent() {
  const { t } = useTranslation()
  const rootRef = useRef<HTMLDivElement>(null)
  const { auth } = useAuthStore()
  const { systemName, logo } = useSystemConfig()
  const isAuthenticated = Boolean(auth.user)
  const { content, isLoaded, isUrl, trustedOrigin } = useHomePageContent()

  const showDefaultHome = isLoaded && !content
  useHomeReveal(rootRef, showDefaultHome)

  if (!isLoaded) {
    return (
      <PublicLayout showMainContainer={false}>
        <main className='flex min-h-screen items-center justify-center'>
          <div className='text-muted-foreground'>{t('Loading...')}</div>
        </main>
      </PublicLayout>
    )
  }

  if (content) {
    if (isUrl) {
      return (
        <PublicPageFrame
          src={content}
          trustedOrigin={trustedOrigin}
          home
          title={t('Custom Home Page')}
        />
      )
    }

    const contentIsHtml = isLikelyHtml(content)

    if (contentIsHtml) {
      return (
        <PublicLayout showMainContainer={false}>
          <RichContent
            mode='html'
            htmlVariant='isolated'
            content={content}
            className='custom-home-content'
          />
        </PublicLayout>
      )
    }

    return (
      <PublicLayout>
        <div className='mx-auto max-w-6xl px-4 py-8'>
          <RichContent
            mode='markdown'
            content={content}
            className='custom-home-content'
          />
        </div>
      </PublicLayout>
    )
  }

  const brandName =
    systemName && systemName !== DEFAULT_SYSTEM_NAME
      ? systemName
      : t('PurplePolaris')

  const apiOrigin =
    typeof window !== 'undefined' &&
    /^https?:\/\//i.test(window.location.origin)
      ? window.location.origin
      : 'https://api.example.com'

  return (
    <div className='home-atelier' ref={rootRef}>
      <HomeHeader
        brandName={brandName}
        logo={logo}
        isAuthenticated={isAuthenticated}
        user={auth.user}
      />
      <HeroSection isAuthenticated={isAuthenticated} />
      <ProtocolShowcaseSection apiOrigin={apiOrigin} />
      <ModelStudioSection />
      <ValueBentoSection brandName={brandName} />
      <OnboardingSection apiOrigin={apiOrigin} brandName={brandName} />
      <ClosingCtaSection
        brandName={brandName}
        logo={logo}
        isAuthenticated={isAuthenticated}
      />
      <HomeFooter
        brandName={brandName}
        logo={logo}
        isAuthenticated={isAuthenticated}
      />
    </div>
  )
}
