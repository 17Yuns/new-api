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
import { Route } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import {
  SecureVerificationDialog,
  useSecureVerification,
} from '@/features/auth/secure-verification'
import { handleServerError } from '@/lib/handle-server-error'
import { ROLE } from '@/lib/roles'
import { AuthOperationError } from '@/lib/secure-verification'
import { useAuthStore } from '@/stores/auth-store'

import { closeTraceAccess, openTraceAccess } from './api'
import type { TraceAccess } from './types'

const TraceDialog = lazy(() => import('./trace-dialog'))
type Target = { channelId?: number; requestId?: string }

export function TraceTrigger(props: Target) {
  const user = useAuthStore((s) => s.auth.user)
  const session = useAuthStore((s) => s.auth.session)
  if (user?.role !== ROLE.SUPER_ADMIN || !session) return null
  return (
    <VerifiedTraceTrigger
      key={`${user.id}:${session.sid}:${props.channelId}:${props.requestId}`}
      {...props}
    />
  )
}

function VerifiedTraceTrigger(props: Target) {
  const { t } = useTranslation()
  const { requestVerification, cancel, dialogProps } = useSecureVerification()
  const [grant, setGrant] = useState<TraceAccess | null>(null)
  const [busy, setBusy] = useState(false)
  const operation = useRef<AbortController | null>(null)
  const active = useRef<TraceAccess | null>(null)
  const release = useCallback(() => {
    operation.current?.abort()
    operation.current = null
    cancel()
    const current = active.current
    active.current = null
    if (current) {
      void closeTraceAccess(current.access).catch(() => {
        /* Server expiry remains in force. */
      })
    }
  }, [cancel])
  useEffect(() => release, [release])
  const close = useCallback(() => {
    release()
    setGrant(null)
    setBusy(false)
  }, [release])
  const expired = useCallback(() => {
    if (!active.current) return
    close()
    toast.error(t('Security verification has expired. Please verify again.'))
  }, [close, t])
  useEffect(() => {
    if (!grant) return
    const timer = window.setTimeout(
      expired,
      Math.min(300000, Math.max(0, grant.expires_ms - Date.now()))
    )
    return () => window.clearTimeout(timer)
  }, [grant, expired])

  async function open() {
    if (operation.current || active.current) return
    const current = new AbortController()
    operation.current = current
    setBusy(true)
    try {
      const proof = await requestVerification({
        scope: 'channel.trace.read',
        title: t('Request traces'),
        description: t(
          'Verify your identity for five minutes of access. Viewing request details is audited.'
        ),
      })
      if (!proof || current.signal.aborted) return
      const access = await openTraceAccess(proof.proof_token, current.signal)
      if (current.signal.aborted) {
        void closeTraceAccess(access.access).catch(() => {})
        return
      }
      active.current = access
      setGrant(access)
    } catch (error) {
      if (!current.signal.aborted) {
        handleServerError(AuthOperationError.from(error))
      }
    } finally {
      if (operation.current === current) {
        operation.current = null
        setBusy(false)
      }
    }
  }
  return (
    <>
      <Button
        type='button'
        variant='outline'
        size='sm'
        onClick={() => void open()}
        disabled={busy || Boolean(grant)}
      >
        <Route className='size-4' aria-hidden />
        {props.requestId ? t('View request trace') : t('Request traces')}
      </Button>
      <SecureVerificationDialog {...dialogProps} />
      {grant && (
        <Suspense fallback={<LoadingState inline size='sm' />}>
          <TraceDialog
            {...props}
            grant={grant}
            onClose={close}
            onExpired={expired}
          />
        </Suspense>
      )}
    </>
  )
}
