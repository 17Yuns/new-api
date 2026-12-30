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
import { useQuery } from '@tanstack/react-query'
import { Crown, CalendarClock, Package } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { GroupBadge } from '@/components/group-badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Combobox } from '@/components/ui/combobox'
import { Separator } from '@/components/ui/separator'
import { submitPaymentForm } from '@/features/wallet/lib/payment'
import { toIntlLocale } from '@/i18n/languages'
import { getCurrencyDisplay } from '@/lib/currency'
import { formatNumber, formatQuota } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import {
  getServerErrorMessage,
  requireServerSuccess,
} from '@/lib/server-error-message'
import { statusQueryOptions } from '@/lib/status-query'

import {
  getSubscriptionQuotes,
  paySubscriptionStripe,
  paySubscriptionCreem,
  paySubscriptionEpay,
  paySubscriptionWaffoPancake,
  paySubscriptionBalance,
} from '../../api'
import {
  formatPlanPrice,
  formatSettlementPrice,
  formatDuration,
  formatResetPeriod,
} from '../../lib'
import type {
  PlanRecord,
  SubscriptionProvider,
  SubscriptionQuote,
  SubscriptionQuoteRequest,
} from '../../types'

interface PaymentMethod {
  type: string
  name?: string
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  plan: PlanRecord | null
  enableStripe?: boolean
  enableCreem?: boolean
  enableWaffoPancake?: boolean
  enableOnlineTopUp?: boolean
  epayMethods?: PaymentMethod[]
  purchaseLimit?: number
  purchaseCount?: number
  userQuota?: number
  onPurchaseSuccess?: () => void | Promise<void>
}

const payByProvider = {
  stripe: paySubscriptionStripe,
  balance: paySubscriptionBalance,
  epay: paySubscriptionEpay,
  creem: paySubscriptionCreem,
  waffo_pancake: paySubscriptionWaffoPancake,
}

export function SubscriptionPurchaseDialog(props: Props) {
  if (!props.open || !props.plan) return null
  return <PurchaseForm {...props} plan={props.plan} key={props.plan.plan.id} />
}

function PurchaseForm(props: Props & { plan: PlanRecord }) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const listed = props.plan.plan
  const [paying, setPaying] = useState(false)
  const [pendingWallet, setPendingWallet] = useState<{
    request: SubscriptionQuoteRequest
    quote: SubscriptionQuote
  }>()
  const [method, setMethod] = useState('')
  const [currency, setCurrency] = useState('')
  const [activation, setActivation] = useState<'immediate' | 'extend'>(
    listed.activation_mode === 'extend' ? 'extend' : 'immediate'
  )
  const limitReached =
    !pendingWallet &&
    (props.purchaseLimit ?? 0) > 0 &&
    (props.purchaseCount ?? 0) >= (props.purchaseLimit ?? 0)
  const userQuota = Math.max(0, Number(props.userQuota || 0))
  const methods: {
    value: string
    label: string
    provider: SubscriptionProvider
    method: string
  }[] = []
  if (listed.allow_balance_pay !== false) {
    methods.push({
      provider: 'balance',
      method: 'balance',
      value: 'balance',
      label: t('Pay with Balance'),
    })
  }
  if (props.enableStripe && listed.stripe_price_id) {
    methods.push({
      provider: 'stripe',
      method: 'stripe',
      value: 'stripe',
      label: 'Stripe',
    })
  }
  if (props.enableCreem && listed.creem_product_id) {
    methods.push({
      provider: 'creem',
      method: 'creem',
      value: 'creem',
      label: 'Creem',
    })
  }
  if (props.enableWaffoPancake && listed.waffo_pancake_product_id) {
    methods.push({
      provider: 'waffo_pancake',
      method: 'waffo_pancake',
      value: 'waffo_pancake',
      label: 'Waffo Pancake',
    })
  }
  if (props.enableOnlineTopUp) {
    for (const item of props.epayMethods ?? []) {
      methods.push({
        provider: 'epay',
        method: item.type,
        value: `epay/${item.type}`,
        label: item.name || item.type,
      })
    }
  }
  const selected = methods.find((entry) => entry.value === method) ?? methods[0]
  const request: SubscriptionQuoteRequest | undefined =
    pendingWallet?.request ??
    (selected && {
      plan_id: listed.id,
      provider: selected.provider,
      payment_method: selected.method,
      activation,
    })
  const quotes = useQuery({
    queryKey: ['subscription-quote', request],
    queryFn: async ({ client }) => {
      if (!request) return []
      const { data } = requireServerSuccess(
        await getSubscriptionQuotes(request)
      )
      const terms =
        data?.filter((item) => item.plan?.id === request.plan_id) ?? []
      // An open wallet tab can still have the previous rate after an admin edit.
      const rate = terms.find((item) => item.usd_to_cny)?.usd_to_cny
      if (
        rate &&
        Number(rate) !== getCurrencyDisplay().config.usdExchangeRate
      ) {
        await client.fetchQuery({
          ...statusQueryOptions,
          staleTime: 0,
          retry: false,
          meta: { errorToast: false, redirectOnServerError: false },
        })
        if (Number(rate) !== getCurrencyDisplay().config.usdExchangeRate) {
          return []
        }
      }
      return terms
    },
    enabled: !!request && !limitReached && !pendingWallet,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    meta: { errorToast: false, redirectOnServerError: false },
  })
  const quote =
    pendingWallet?.quote ??
    quotes.data?.find((item) => item.currency === currency) ??
    quotes.data?.[0]
  const plan = quote?.plan ?? listed
  const canChoose =
    plan.activation_mode === 'choice' && Boolean(props.purchaseCount)
  const totalAmount = Number(plan.total_amount || 0)
  const price = formatPlanPrice(plan)
  const wallet = request?.provider === 'balance'
  const insufficientBalance =
    wallet && !pendingWallet && !!quote && userQuota < quote.wallet_quota
  const canPay =
    !limitReached &&
    !paying &&
    !!request &&
    !!quote &&
    !quotes.isFetching &&
    !quotes.isError &&
    !insufficientBalance
  const handleOpenChange = (open: boolean) => {
    if (!paying) props.onOpenChange(open)
  }

  async function confirmPayment() {
    if (!canPay || !quote || !request) return
    setPaying(true)
    try {
      const response = await payByProvider[request.provider]({
        ...request,
        currency: quote.currency,
        quote_version: quote.quote_version,
      })
      if (wallet && response.success) {
        toast.success(t('Subscription purchased successfully'))
        void props.onPurchaseSuccess?.()
      } else if (
        response.message === 'success' &&
        response.url &&
        request.provider === 'epay'
      ) {
        submitPaymentForm(response.url, response.data ?? {})
        toast.success(t('Payment initiated'))
      } else if (
        response.message === 'success' &&
        (response.data?.pay_link || response.data?.checkout_url)
      ) {
        window.location.assign(
          response.data.pay_link || response.data.checkout_url || ''
        )
      } else {
        handleServerError(response, t('Payment request failed'))
        setPendingWallet(undefined)
        void quotes.refetch()
        return
      }
      props.onOpenChange(false)
    } catch (error) {
      if (wallet) {
        // A lost response may follow a committed purchase. Retry that checkout ID.
        setPendingWallet({ request, quote })
      } else {
        handleServerError(error, t('Payment request failed'))
        void quotes.refetch()
      }
    } finally {
      setPaying(false)
    }
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={handleOpenChange}
      title={
        <>
          <Crown className='h-5 w-5' />
          {t('Purchase Subscription')}
        </>
      }
      contentClassName='max-sm:w-[calc(100vw-1.5rem)] sm:max-w-md'
      titleClassName='flex items-center gap-2'
      contentHeight='auto'
      bodyClassName='space-y-4'
    >
      <div className='space-y-3 sm:space-y-4'>
        <div className='bg-muted/50 space-y-2.5 rounded-lg border p-3 sm:space-y-3 sm:p-4'>
          <div className='flex justify-between'>
            <span className='text-muted-foreground text-sm'>
              {t('Plan Name')}
            </span>
            <span className='max-w-[200px] truncate text-sm font-medium'>
              {plan.title}
            </span>
          </div>
          <div className='flex items-center justify-between'>
            <span className='text-muted-foreground text-sm'>
              {t('Validity Period')}
            </span>
            <span className='flex items-center gap-1 text-sm'>
              <CalendarClock className='h-3.5 w-3.5' />
              {formatDuration(plan, t)}
            </span>
          </div>
          {formatResetPeriod(plan, t) !== t('No Reset') && (
            <div className='flex justify-between'>
              <span className='text-muted-foreground text-sm'>
                {t('Reset Period')}
              </span>
              <span className='text-sm'>{formatResetPeriod(plan, t)}</span>
            </div>
          )}
          <div className='flex items-center justify-between'>
            <span className='text-muted-foreground text-sm'>
              {t('Plan Quota')}
            </span>
            <span className='flex items-center gap-1 text-sm'>
              <Package className='h-3.5 w-3.5' />
              {totalAmount > 0 ? formatQuota(totalAmount) : t('Unlimited')}
            </span>
          </div>
          {!!plan.concurrency_limit && (
            <p className='text-muted-foreground text-sm'>
              {t('Concurrent requests per account: {{limit}}', {
                limit: formatNumber(plan.concurrency_limit, locale),
              })}
            </p>
          )}
          {plan.upgrade_group && (
            <div className='flex items-center justify-between'>
              <span className='text-muted-foreground text-sm'>
                {t('Upgrade Group')}
              </span>
              <GroupBadge group={plan.upgrade_group} />
            </div>
          )}
          <Separator />
          <div className='flex items-center justify-between'>
            <span className='text-sm font-medium'>{t('Plan Price')}</span>
            <span className='text-primary text-lg font-bold'>{price}</span>
          </div>
        </div>
        {canChoose && (
          <div className='space-y-2'>
            <p className='text-sm font-medium'>{t('Repeat purchases')}</p>
            <Combobox
              aria-label={t('Repeat purchases')}
              disabled={paying || !!pendingWallet}
              value={activation}
              options={[
                { value: 'immediate', label: t('Start immediately') },
                { value: 'extend', label: t('Start after the current term') },
              ]}
              onValueChange={(next) => {
                if (next === 'immediate' || next === 'extend') {
                  setActivation(next)
                }
              }}
            />
          </div>
        )}
        {Boolean(props.purchaseCount) && (
          <p className='text-muted-foreground text-xs'>
            {activation === 'extend'
              ? t(
                  'The new term starts after the last term of this plan. Quota and group benefits start then.'
                )
              : t(
                  'Each purchase starts immediately. Existing subscriptions keep their original end dates.'
                )}
          </p>
        )}
        {limitReached && (
          <Alert variant='destructive'>
            <AlertDescription>
              {t('Purchase limit reached')} ({props.purchaseCount}/
              {props.purchaseLimit})
            </AlertDescription>
          </Alert>
        )}

        {!limitReached &&
          (methods.length ? (
            <div className='space-y-3'>
              <div className='space-y-1.5'>
                <p className='text-sm font-medium'>
                  {t('Select payment method')}
                </p>
                <Combobox
                  options={methods}
                  aria-label={t('Select payment method')}
                  value={selected.value}
                  disabled={paying || !!pendingWallet}
                  onValueChange={(next) => {
                    if (next) {
                      setMethod(next)
                      setCurrency('')
                    }
                  }}
                />
              </div>
              {quotes.isFetching && (
                <p role='status' className='text-muted-foreground text-sm'>
                  {t('Checking the price…')}
                </p>
              )}
              {!quotes.isFetching && (quotes.isError || !quote) && (
                <Alert variant='destructive'>
                  <AlertDescription>
                    {getServerErrorMessage(
                      quotes.error,
                      t('Cannot verify the subscription product or price')
                    )}
                  </AlertDescription>
                  <Button
                    variant='outline'
                    size='sm'
                    onClick={() => void quotes.refetch()}
                  >
                    {t('Retry')}
                  </Button>
                </Alert>
              )}
              {!quotes.isFetching && !quotes.isError && quote && (
                <>
                  {quotes.data && quotes.data.length > 1 && (
                    <div className='space-y-1.5'>
                      <p className='text-sm font-medium'>
                        {t('Payment currency')}
                      </p>
                      <Combobox
                        aria-label={t('Payment currency')}
                        value={quote.currency}
                        disabled={paying || !!pendingWallet}
                        options={quotes.data.map((item) => ({
                          value: item.currency,
                          label: item.currency,
                        }))}
                        onValueChange={(next: string | null) =>
                          setCurrency(next ?? '')
                        }
                      />
                    </div>
                  )}
                  {quote.recurring && (
                    <Alert variant='destructive'>
                      <AlertDescription>
                        {t(
                          'The provider may charge you again. Later charges do not automatically extend this plan.'
                        )}
                      </AlertDescription>
                    </Alert>
                  )}
                  {wallet && (
                    <div className='text-muted-foreground space-y-1 text-xs'>
                      <div className='flex justify-between'>
                        <span>{t('Wallet quota required')}</span>
                        <span>{formatQuota(quote.wallet_quota)}</span>
                      </div>
                      <div className='flex justify-between'>
                        <span>{t('Available')}</span>
                        <span>{formatQuota(userQuota)}</span>
                      </div>
                      {insufficientBalance && (
                        <Alert variant='destructive'>
                          <AlertDescription>
                            {t('Insufficient balance')}
                          </AlertDescription>
                        </Alert>
                      )}
                    </div>
                  )}
                  <div
                    className='flex items-center justify-between'
                    aria-live='polite'
                  >
                    <span className='text-sm font-medium'>
                      {t('Amount Due')}
                    </span>
                    <span className='text-primary text-lg font-bold'>
                      {formatSettlementPrice(
                        Number(quote.amount),
                        quote.currency
                      )}
                    </span>
                  </div>
                </>
              )}
              {pendingWallet && (
                <Alert>
                  <AlertDescription>
                    {t(
                      'Payment status is unknown. Check your subscriptions or retry here to confirm the same purchase.'
                    )}
                  </AlertDescription>
                </Alert>
              )}
              <Button
                className='w-full'
                onClick={confirmPayment}
                disabled={!canPay}
              >
                {pendingWallet ? t('Retry') : t('Confirm payment')}
              </Button>
            </div>
          ) : (
            <Alert>
              <AlertDescription>
                {t('No payment methods available')}
              </AlertDescription>
            </Alert>
          ))}
      </div>
    </Dialog>
  )
}
