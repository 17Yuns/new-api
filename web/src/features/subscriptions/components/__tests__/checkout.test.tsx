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
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { useSystemConfigStore } from '@/stores/system-config-store'

import {
  formatPlanPrice,
  planToFormValues,
  formValuesToPlanPayload,
} from '../../lib'
import { subscriptionPlanSchema } from '../../types'
import { SubscriptionPurchaseDialog } from '../dialogs/subscription-purchase-dialog'

const initial = useSystemConfigStore.getState().config
const plan = subscriptionPlanSchema.parse({
  id: 12,
  title: 'Monthly',
  currency: 'CNY',
  price_amount: 259,
  activation_mode: 'choice',
  duration_unit: 'month',
  duration_value: 1,
  quota_reset_period: 'never',
  max_purchase_per_user: 0,
  enabled: true,
  sort_order: 0,
  total_amount: 50000,
  stripe_price_id: 'price_plan',
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useSystemConfigStore.getState().setConfig(initial)
})

it('displays in the site currency and saves the original CNY amount and renewal setting', () => {
  const configure = useSystemConfigStore.getState().setConfig
  configure({
    currency: {
      ...initial.currency,
      quotaDisplayType: 'CNY',
      usdExchangeRate: 7,
    },
  })
  expect(formatPlanPrice(plan)).toMatch(/[¥￥]259/)
  expect(formatPlanPrice({ price_amount: 10, currency: 'USD' })).toMatch(
    /[¥￥]70/
  )
  configure({
    currency: {
      ...initial.currency,
      quotaDisplayType: 'USD',
      usdExchangeRate: 7,
    },
  })
  expect(formatPlanPrice(plan)).toMatch(/\$37/)
  expect(formValuesToPlanPayload(planToFormValues(plan)).plan).toMatchObject({
    currency: 'CNY',
    price_amount: 259,
    activation_mode: 'choice',
  })
})

it('submits only the selected server quote and refreshes it after a change', async () => {
  const user = userEvent.setup()
  useSystemConfigStore.getState().setConfig({
    currency: {
      ...initial.currency,
      quotaDisplayType: 'CNY',
      usdExchangeRate: 7,
    },
  })
  const post = vi.spyOn(api, 'post')
  let revision = 1
  const revised = {
    ...plan,
    title: 'New monthly plan',
    price_amount: 260,
    duration_value: 3,
    total_amount: 0,
    concurrency_limit: 13,
  }
  post.mockImplementation(async (url, request) => {
    if (url === '/api/subscription/quote') {
      const mode = (request as { activation: string }).activation
      const current = revision === 1 ? plan : revised
      return {
        data: {
          success: true,
          data: [
            {
              plan: current,
              currency: 'USD',
              amount: revision === 1 ? '37.00' : '37.14',
              recurring: true,
              quote_version: `usd-${mode}`,
              wallet_quota: 0,
            },
            {
              plan: current,
              currency: 'CNY',
              amount: revision === 1 ? '259.00' : '260.00',
              recurring: true,
              quote_version: `cny-${mode}`,
              wallet_quota: 0,
            },
          ],
        },
      }
    }
    revision++
    return { data: { success: false, message: 'Price changed' } }
  })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SubscriptionPurchaseDialog
        open
        plan={{ plan: { ...plan, allow_balance_pay: false } }}
        enableStripe
        purchaseCount={1}
        onOpenChange={vi.fn()}
      />
    </QueryClientProvider>
  )
  await screen.findByText(/37(\.00)? USD/)
  expect(screen.getByText(/The provider may charge you again/)).toBeVisible()
  await user.click(screen.getByRole('combobox', { name: 'Repeat purchases' }))
  await user.click(
    await screen.findByRole('option', { name: 'Start after the current term' })
  )
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/api/subscription/quote',
      expect.objectContaining({ activation: 'extend' })
    )
  )
  await user.click(
    await screen.findByRole('combobox', { name: 'Payment currency' })
  )
  await user.click(await screen.findByRole('option', { name: 'CNY' }))
  expect(await screen.findByText(/259(\.00)? CNY/)).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Confirm payment' }))
  expect(post).toHaveBeenCalledWith('/api/subscription/stripe/pay', {
    plan_id: 12,
    provider: 'stripe',
    payment_method: 'stripe',
    activation: 'extend',
    currency: 'CNY',
    quote_version: 'cny-extend',
  })
  expect(await screen.findByText(/260(\.00)? CNY/)).toBeVisible()
  expect(screen.getByText(revised.title)).toBeVisible()
  expect(screen.getByText(formatPlanPrice(revised))).toBeVisible()
  expect(screen.getByText('3 months')).toBeVisible()
  expect(screen.getByText('Unlimited')).toBeVisible()
  expect(screen.getByText(/Concurrent requests per account: 13/)).toBeVisible()
  expect(screen.queryByText(formatPlanPrice(plan))).toBeNull()
  expect(post.mock.calls.filter(([url]) => url.endsWith('/pay'))).toHaveLength(
    1
  )
})

it('refreshes a stale display rate and blocks confirmation until it matches the settlement quote', async () => {
  const user = userEvent.setup()
  useSystemConfigStore.getState().setConfig({
    currency: {
      ...initial.currency,
      quotaDisplayType: 'CNY',
      usdExchangeRate: 7,
    },
  })
  const get = vi.spyOn(api, 'get')
  for (const rate of [7, 8]) {
    get.mockResolvedValueOnce({
      data: {
        success: true,
        data: { quota_display_type: 'CNY', usd_exchange_rate: rate },
      },
    })
  }
  vi.spyOn(api, 'post').mockResolvedValue({
    data: {
      success: true,
      data: [
        {
          plan: { ...plan, price_amount: 70 },
          currency: 'USD',
          usd_to_cny: '8',
          amount: '8.75',
          wallet_quota: 4375000,
          quote_version: 'wallet-repriced',
        },
      ],
    },
  })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SubscriptionPurchaseDialog
        open
        plan={{ plan }}
        userQuota={10000000}
        onOpenChange={vi.fn()}
      />
    </QueryClientProvider>
  )
  await screen.findByText('Cannot verify the subscription product or price')
  expect(screen.getByRole('button', { name: 'Confirm payment' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('8.75 USD')).toBeVisible()
  expect(screen.getAllByText(/[¥￥]70/)).toHaveLength(2)
  expect(screen.getByText(/[¥￥]160/)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Confirm payment' })).toBeEnabled()
  expect(get).toHaveBeenCalledWith('/api/status')
})

it('uses the server wallet cost and keeps fixed activation and currency read-only', async () => {
  vi.spyOn(api, 'post').mockResolvedValue({
    data: {
      success: true,
      data: [
        {
          plan: { ...plan, activation_mode: 'extend' },
          currency: 'USD',
          amount: '37.00',
          wallet_quota: 18500000,
          quote_version: 'wallet',
        },
      ],
    },
  })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SubscriptionPurchaseDialog
        open
        plan={{ plan: { ...plan, activation_mode: 'extend' } }}
        purchaseCount={2}
        userQuota={18499999}
        onOpenChange={vi.fn()}
      />
    </QueryClientProvider>
  )
  expect(await screen.findByText('Insufficient balance')).toBeVisible()
  expect(screen.queryByText(/The provider may charge you again/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Confirm payment' })).toBeDisabled()
  expect(
    screen.queryByRole('combobox', { name: 'Repeat purchases' })
  ).toBeNull()
  expect(
    screen.queryByRole('combobox', { name: 'Payment currency' })
  ).toBeNull()
})

it('retries the same wallet checkout after losing the payment response and reconnecting', async () => {
  const user = userEvent.setup()
  const success = vi.fn()
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValueOnce({
      data: {
        success: true,
        data: [
          {
            plan,
            currency: 'USD',
            amount: '37.00',
            wallet_quota: 18500000,
            quote_version: 'wallet-first',
          },
        ],
      },
    })
    .mockRejectedValueOnce(new Error('Connection lost'))
    .mockResolvedValueOnce({ data: { success: true } })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SubscriptionPurchaseDialog
        open
        plan={{ plan }}
        purchaseCount={1}
        userQuota={18500000}
        onOpenChange={vi.fn()}
        onPurchaseSuccess={success}
      />
    </QueryClientProvider>
  )
  await screen.findByText(/37(\.00)? USD/)
  await user.click(screen.getByRole('button', { name: 'Confirm payment' }))
  expect(await screen.findByText(/Payment status is unknown/)).toBeVisible()
  expect(success).not.toHaveBeenCalled()
  onlineManager.setOnline(false)
  onlineManager.setOnline(true)
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  await waitFor(() => expect(success).toHaveBeenCalledTimes(1))
  expect(post).toHaveBeenCalledTimes(3)
  expect(post.mock.calls[1]).toEqual([
    '/api/subscription/balance/pay',
    expect.objectContaining({ quote_version: 'wallet-first' }),
  ])
  expect(post.mock.calls[2]).toEqual(post.mock.calls[1])
})
