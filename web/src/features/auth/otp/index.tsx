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
import { ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { AuthLayout } from '../auth-layout'
import { OtpForm } from './components/otp-form'

export function Otp() {
  const { t } = useTranslation()
  return (
    <AuthLayout>
      <div className='w-full space-y-6'>
        <div className='auth-card-head'>
          <div className='auth-status-badge mb-3' aria-hidden='true'>
            <ShieldCheck className='size-6' />
          </div>
          <div className='auth-card-kicker'>
            <i />
            <span>{t('Two-step verification')}</span>
          </div>
          <h2 className='auth-heading'>{t('Security verification')}</h2>
          <p className='auth-subtext mt-1.5'>
            {t('Verify your identity to finish signing in.')}
          </p>
        </div>

        <OtpForm />

        <div className='auth-card-footer'>
          <p className='auth-subtext'>
            {t('Session expired?')}{' '}
            <Link to='/sign-in' className='auth-inline-link'>
              {t('Re-login')}
            </Link>
          </p>
        </div>
      </div>
    </AuthLayout>
  )
}
