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
import { TermsFooter } from '../components/terms-footer'
import { SignUpForm } from './components/sign-up-form'

export function SignUp() {
  const { t } = useTranslation()
  const { status } = useStatus()

  return (
    <AuthLayout>
      <div className='w-full space-y-6'>
        <div className='auth-card-head'>
          <div className='auth-card-kicker'>
            <i />
            <span>{t('Get started')}</span>
          </div>
          <h2 className='auth-heading'>{t('Create an account')}</h2>
          <p className='auth-subtext mt-1.5'>
            {t(
              'Create an account to issue scoped keys and call models via one endpoint.'
            )}
          </p>
        </div>

        <SignUpForm />

        <div className='auth-card-footer'>
          <p className='auth-subtext'>
            {t('Already have an account?')}{' '}
            <Link to='/sign-in' className='auth-inline-link'>
              {t('Sign in')}
            </Link>
          </p>
          <TermsFooter variant='sign-up' status={status} />
        </div>
      </div>
    </AuthLayout>
  )
}
