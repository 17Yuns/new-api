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
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { logout } from '@/features/auth/api'
import { useStatus } from '@/hooks/use-status'
import { clearAuthenticatedClientState } from '@/lib/auth-session'
import { handleServerError } from '@/lib/handle-server-error'
import { useAuthStore } from '@/stores/auth-store'

interface SignOutDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function SignOutDialog({ open, onOpenChange }: SignOutDialogProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [isSigningOut, setIsSigningOut] = useState(false)

  const session = useAuthStore((state) => state.auth.session)
  const { status } = useStatus()
  const [providerSID, setProviderSID] = useState<string>()
  const slug = session?.login_method.startsWith('oauth:')
    ? session.login_method.slice(6)
    : ''
  const canLogout = Boolean(
    slug && status?.oidc_logout_providers?.includes(slug)
  )
  const includeProvider = Boolean(
    canLogout && session && session.sid === providerSID
  )
  const handleSignOut = async () => {
    setIsSigningOut(true)
    try {
      const response = await logout(includeProvider ? slug : undefined)
      if (!response.success) {
        handleServerError(response, t('Failed to sign out session'))
        return
      }

      clearAuthenticatedClientState(queryClient)
      if (includeProvider) {
        const target = (
          response.data as { provider_logout_url?: string } | undefined
        )?.provider_logout_url
        if (
          target &&
          URL.canParse(target) &&
          new URL(target).protocol === 'https:'
        ) {
          window.location.replace(target)
          return
        }
        toast.warning(
          t('Signed out here. Provider sign-out could not be confirmed.')
        )
      } else toast.success(t('Signed out'))
      void navigate({ to: '/sign-in', replace: true })
    } catch (error: unknown) {
      handleServerError(error, t('Failed to sign out session'))
    } finally {
      setIsSigningOut(false)
    }
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => {
        setProviderSID(undefined)
        onOpenChange(next)
      }}
      title={t('Sign out')}
      desc={t(
        'Are you sure you want to sign out? You will need to sign in again to access your account.'
      )}
      confirmText={t('Sign out')}
      handleConfirm={handleSignOut}
      isLoading={isSigningOut}
      className='sm:max-w-sm'
    >
      {canLogout && (
        <label className='flex items-start gap-2 text-sm'>
          <Checkbox
            checked={includeProvider}
            disabled={isSigningOut}
            onCheckedChange={(value) =>
              setProviderSID(value ? session?.sid : undefined)
            }
          />
          {t(
            'Also sign out of the identity provider. This can affect other apps.'
          )}
        </label>
      )}
    </ConfirmDialog>
  )
}
