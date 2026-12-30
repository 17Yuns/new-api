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
import { Link, useSearch } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { useStatus } from '@/hooks/use-status'

import { AuthLayout } from '../auth-layout'
import { TermsFooter } from '../components/terms-footer'
import { UserAuthForm } from './components/user-auth-form'

export function SignIn() {
  const { t } = useTranslation()
  const { redirect, provider_logout } = useSearch({ from: '/(auth)/sign-in' })
  const { status } = useStatus()

  const showSignUp =
    !status?.self_use_mode_enabled &&
    (status?.register_enabled ?? status?.data?.register_enabled ?? true)
  const hasTerms = Boolean(
    status?.user_agreement_enabled || status?.privacy_policy_enabled
  )

  return (
    <AuthLayout>
      <div className='w-full space-y-6'>
        <div className='auth-card-head'>
          <div className='auth-card-kicker'>
            <i />
            <span>{t('Welcome back')}</span>
          </div>
          <h2 className='auth-heading'>{t('Sign in')}</h2>
          <p className='auth-subtext mt-1.5'>
            {t('Manage your API keys, usage logs, and account balance.')}
          </p>
        </div>

        {provider_logout === 'incomplete' && (
          <p role='alert' className='text-muted-foreground text-sm'>
            {t('Signed out here. Provider sign-out could not be confirmed.')}
          </p>
        )}
        <UserAuthForm redirectTo={redirect} />

        {showSignUp || hasTerms ? (
          <div className='auth-card-footer'>
            {showSignUp ? (
              <p className='auth-subtext'>
                {t("Don't have an account?")}{' '}
                <Link to='/sign-up' className='auth-inline-link'>
                  {t('Sign up')}
                </Link>
              </p>
            ) : null}
            <TermsFooter variant='sign-in' status={status} />
          </div>
        ) : null}
      </div>
    </AuthLayout>
  )
}
