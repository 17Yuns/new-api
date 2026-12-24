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
import { useTranslation } from 'react-i18next'

import { useStatus } from '@/hooks/use-status'

import { AuthLayout } from '../auth-layout'
import { ForgotPasswordForm } from './components/forgot-password-form'

export function ForgotPassword() {
  const { t } = useTranslation()
  const { status } = useStatus()
  const passwordLoginEnabled =
    status?.password_login_enabled ??
    status?.data?.password_login_enabled ??
    true
  const showSignUp =
    passwordLoginEnabled &&
    !status?.self_use_mode_enabled &&
    (status?.register_enabled ?? status?.data?.register_enabled ?? true)

  return (
    <AuthLayout>
      <div className='w-full space-y-6'>
        <div className='auth-card-head'>
          <div className='auth-card-kicker'>
            <i />
            <span>{t('Account recovery')}</span>
          </div>
          <h2 className='auth-heading'>{t('Forgot password')}</h2>
          <p className='auth-subtext mt-1.5'>
            {passwordLoginEnabled
              ? t(
                  'Enter your registered email and we will send you a link to reset your password.'
                )
              : t('Password login has been disabled by administrator')}
          </p>
        </div>

        {passwordLoginEnabled && <ForgotPasswordForm />}

        <div className='auth-card-footer'>
          <p className='auth-subtext'>
            {showSignUp && `${t("Don't have an account?")} `}
            <Link
              to={showSignUp ? '/sign-up' : '/sign-in'}
              className='auth-inline-link'
            >
              {showSignUp ? t('Sign up') : t('Sign in')}
            </Link>
          </p>
        </div>
      </div>
    </AuthLayout>
  )
}
