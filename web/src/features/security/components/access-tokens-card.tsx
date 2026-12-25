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
import { Clock, KeyRound, Plus, Search, ShieldCheck } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { SectionPageLayout } from '@/components/layout'
import { LoadingState } from '@/components/loading-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { SecureVerificationDialog } from '@/features/auth/secure-verification'
import { AuditLogViewer } from '@/features/usage-logs/audit/components/audit-log-viewer'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

import type { AccessTokenItem as AccessToken } from '../api'
import { useAccessTokens } from '../hooks/use-access-tokens'
import { AccessTokenItem } from './access-token-item'
import { AccessTokenCreateDialog } from './dialogs/access-token-create-dialog'
import { AccessTokenDialog } from './dialogs/access-token-dialog'
import { AccessTokenEditDialog } from './dialogs/access-token-edit-dialog'

interface AccessTokensCardProps {
  /** 'card' embeds inside Security & Access; 'page' renders a full workspace page under Keys. */
  variant?: 'card' | 'page'
}

export function AccessTokensCard(props: AccessTokensCardProps = {}) {
  const variant = props.variant ?? 'card'
  const showAccessRecords = variant !== 'page'
  const { t, i18n } = useTranslation()
  const access = useAccessTokens()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const timeFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    [locale]
  )
  const formatTime = (seconds: number) =>
    timeFormat.format(new Date(seconds * 1000))
  const [createOpen, setCreateOpen] = useState(false)
  const [revokeTarget, setRevokeTarget] = useState<
    AccessToken | 'legacy' | null
  >(null)
  const [editTarget, setEditTarget] = useState<AccessToken | null>(null)
  // undefined shows every access record; a token ref opens the viewer on it.
  const [records, setRecords] = useState<{ tokenRef?: string } | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'active' | 'expired'
  >('all')
  const catalog = access.catalog.data
  const list = access.list.data
  const resourceLabels = useMemo(
    () =>
      new Map(
        catalog?.groups.flatMap((group) =>
          group.resources.map(
            (resource) => [resource.resource, resource.label_key] as const
          )
        ) ?? []
      ),
    [catalog]
  )
  const atLimit = !!list && !!catalog && list.items.length >= catalog.max_tokens
  const [now] = useState(() => Date.now())
  const allItems = useMemo(() => list?.items ?? [], [list?.items])
  const activeCount = allItems.filter(
    (item) => item.expires_at === 0 || item.expires_at * 1000 > now
  ).length
  const expiredCount = allItems.length - activeCount

  const filteredItems = useMemo(() => {
    if (variant !== 'page') return allItems
    const query = searchQuery.trim().toLowerCase()
    return allItems.filter((item) => {
      const isExpired = item.expires_at !== 0 && item.expires_at * 1000 <= now
      if (statusFilter === 'active' && isExpired) return false
      if (statusFilter === 'expired' && !isExpired) return false
      if (!query) return true
      if (item.name.toLowerCase().includes(query)) return true
      if (item.token_hint.toLowerCase().includes(query)) return true
      return item.scopes.some((scope) => {
        const resource = scope.split(':', 1)[0]
        const labelKey = resourceLabels.get(resource)
        return labelKey ? t(labelKey).toLowerCase().includes(query) : false
      })
    })
  }, [allItems, variant, searchQuery, statusFilter, now, resourceLabels, t])

  const hasActiveFilter =
    variant === 'page' &&
    (searchQuery.trim().length > 0 || statusFilter !== 'all')

  const confirmRevoke = async () => {
    const target = revokeTarget
    if (access.pending || !target) return
    setRevokeTarget(null)
    if (target === 'legacy') await access.revokeLegacy()
    else await access.revoke(target.id)
  }

  let content: ReactNode
  if (access.list.isPending) {
    content = (
      <div role='status'>
        <LoadingState size='sm' className='min-h-24' />
      </div>
    )
  } else if (access.list.isError || !list) {
    content = (
      <div role='alert'>
        <ErrorState
          className='min-h-40'
          title={t('Failed to load access tokens')}
          onRetry={() => void access.list.refetch()}
        />
      </div>
    )
  } else {
    const legacy = list.legacy
    const itemsToRender = variant === 'page' ? filteredItems : list.items
    let tokenListNode: ReactNode
    if (list.items.length === 0) {
      tokenListNode = (
        <div className={variant === 'page' ? 'p-6' : ''}>
          <EmptyState
            icon={KeyRound}
            className='min-h-40'
            title={t('No access tokens')}
          />
        </div>
      )
    } else if (itemsToRender.length === 0) {
      tokenListNode = (
        <div className='p-6'>
          <EmptyState
            icon={Search}
            className='min-h-36'
            title={t('No matching items')}
          />
        </div>
      )
    } else {
      tokenListNode = (
        <div className='flex flex-col'>
          {itemsToRender.map((token, index) => (
            <div key={token.id}>
              {index > 0 && <Separator />}
              <AccessTokenItem
                token={token}
                resourceLabels={resourceLabels}
                formatTime={formatTime}
                now={now}
                disabled={access.pending}
                canEdit={!!catalog}
                variant={variant}
                onEdit={setEditTarget}
                onShowRecords={
                  showAccessRecords
                    ? (target) => setRecords({ tokenRef: target.token_ref })
                    : undefined
                }
                onRevoke={setRevokeTarget}
              />
            </div>
          ))}
        </div>
      )
    }

    content = (
      <div className={variant === 'page' ? 'divide-y' : 'space-y-3'}>
        {legacy && (
          <div className={variant === 'page' ? 'p-4' : ''}>
            <div className='space-y-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] p-3.5'>
              <div className='flex flex-wrap items-center gap-2'>
                <Badge
                  variant='outline'
                  className='border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                >
                  {t('Legacy token')}
                </Badge>
                <code className='bg-background/80 border-border/75 text-muted-foreground rounded-md border px-2 py-0.5 font-mono text-xs'>
                  …{legacy.token_hint}
                </code>
              </div>
              <p className='text-muted-foreground flex flex-wrap gap-x-3 gap-y-1 text-xs'>
                {legacy.created_at ? (
                  <span>
                    {t('Created {{time}}', {
                      time: formatTime(legacy.created_at),
                    })}
                  </span>
                ) : null}
                <span>
                  {legacy.last_used_at
                    ? t('Last used {{time}}', {
                        time: formatTime(legacy.last_used_at),
                      })
                    : t('Never used')}
                </span>
              </p>
              <div className='flex flex-wrap items-center justify-between gap-2'>
                <p className='text-sm'>
                  {t(
                    'The legacy token stops working on {{date}}. Create a new token to replace it.',
                    { date: formatTime(legacy.retire_at) }
                  )}
                </p>
                <div className='flex flex-wrap gap-2'>
                  {showAccessRecords && (
                    <Button
                      size='sm'
                      variant='outline'
                      onClick={() => setRecords({ tokenRef: legacy.token_ref })}
                    >
                      {t('Access records')}
                    </Button>
                  )}
                  <Button
                    size='sm'
                    variant='destructive'
                    disabled={access.pending}
                    onClick={() => setRevokeTarget('legacy')}
                  >
                    {t('Revoke')}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
        {tokenListNode}
      </div>
    )
  }

  const dialogs = (
    <>
      {catalog && (
        <AccessTokenCreateDialog
          open={createOpen}
          hidden={access.showVerification}
          catalog={catalog}
          pending={access.pending}
          onOpenChange={setCreateOpen}
          onCreate={access.create}
        />
      )}
      {catalog && editTarget && (
        <AccessTokenEditDialog
          key={editTarget.id}
          token={editTarget}
          hidden={access.showVerification}
          catalog={catalog}
          pending={access.updatePending}
          onClose={() => setEditTarget(null)}
          onSave={(input) => access.update(editTarget.id, input)}
        />
      )}
      {access.createdToken && (
        <AccessTokenDialog
          token={access.createdToken}
          onClose={access.clearCreatedToken}
        />
      )}
      <SecureVerificationDialog {...access.verificationDialogProps} />
      <ConfirmDialog
        open={revokeTarget !== null}
        onOpenChange={(open) => {
          if (!open && !access.pending) setRevokeTarget(null)
        }}
        title={t('Revoke')}
        desc={t(
          'Revoke this access token? Scripts using it stop working immediately.'
        )}
        confirmText={t('Revoke')}
        destructive
        isLoading={access.pending}
        handleConfirm={() => void confirmRevoke()}
      />
      {showAccessRecords && (
        <Sheet
          open={records !== null}
          onOpenChange={(open) => {
            if (!open) setRecords(null)
          }}
        >
          <SheetContent className='w-full sm:max-w-5xl' showCloseButton={false}>
            <SheetHeader className='border-b pr-20'>
              <SheetTitle>{t('Access records')}</SheetTitle>
              <SheetDescription>
                {t(
                  'Audit records start after this feature was enabled. Earlier records remain in Common Logs.'
                )}
              </SheetDescription>
            </SheetHeader>
            <SheetClose
              render={
                <Button
                  size='sm'
                  variant='ghost'
                  className='absolute top-3 right-3'
                />
              }
            >
              {t('Close')}
            </SheetClose>
            <div className='min-h-0 flex-1 px-4 pb-4'>
              {records && (
                <AuditLogViewer
                  key={records.tokenRef ?? 'all'}
                  scope='self'
                  accessOnly
                  currentTokenRef={records.tokenRef}
                  defaultTokenScope={records.tokenRef ? 'current' : undefined}
                />
              )}
            </div>
          </SheetContent>
        </Sheet>
      )}
    </>
  )

  if (variant === 'page') {
    const remainingSlots = catalog
      ? Math.max(0, catalog.max_tokens - allItems.length)
      : 0

    const summaryCards = [
      {
        key: 'active',
        title: t('Active'),
        icon: KeyRound,
        value: formatNumber(activeCount, locale),
        caption: t('Valid for management API calls'),
        dotClass: 'bg-emerald-500',
        cardClass:
          'border-emerald-500/20 bg-gradient-to-br from-emerald-500/[0.06] via-card to-card hover:border-emerald-500/35 dark:border-emerald-400/20 dark:from-emerald-500/[0.11]',
        titleClass: 'text-emerald-700 dark:text-emerald-300',
        iconBoxClass:
          'border border-emerald-500/20 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400',
      },
      {
        key: 'expired',
        title: t('Expired'),
        icon: Clock,
        value: formatNumber(expiredCount, locale),
        caption:
          expiredCount === 0
            ? t('All tokens within validity')
            : t('Revoke expired tokens to keep clean'),
        dotClass: expiredCount > 0 ? 'bg-rose-500' : 'bg-orange-500',
        cardClass:
          expiredCount > 0
            ? 'border-rose-500/20 bg-gradient-to-br from-rose-500/[0.06] via-card to-card hover:border-rose-500/35 dark:border-rose-400/20 dark:from-rose-500/[0.11]'
            : 'border-orange-500/20 bg-gradient-to-br from-orange-500/[0.06] via-card to-card hover:border-orange-500/35 dark:border-orange-400/20 dark:from-orange-500/[0.11]',
        titleClass:
          expiredCount > 0
            ? 'text-rose-700 dark:text-rose-300'
            : 'text-orange-700 dark:text-orange-300',
        iconBoxClass:
          expiredCount > 0
            ? 'border border-rose-500/20 bg-rose-500/12 text-rose-600 dark:text-rose-400'
            : 'border border-orange-500/20 bg-orange-500/12 text-orange-600 dark:text-orange-400',
      },
      {
        key: 'limit',
        title: t('Token limit'),
        icon: ShieldCheck,
        value: catalog
          ? `${formatNumber(allItems.length, locale)} / ${formatNumber(catalog.max_tokens, locale)}`
          : formatNumber(allItems.length, locale),
        caption: catalog
          ? t('{{count}} slots remaining', { count: remainingSlots })
          : t('Scoped credentials per account'),
        dotClass: 'bg-sky-500',
        cardClass:
          'border-sky-500/20 bg-gradient-to-br from-sky-500/[0.06] via-card to-card hover:border-sky-500/35 dark:border-sky-400/20 dark:from-sky-500/[0.11]',
        titleClass: 'text-sky-700 dark:text-sky-300',
        iconBoxClass:
          'border border-sky-500/20 bg-sky-500/12 text-sky-600 dark:text-sky-400',
      },
    ]

    const filterOptions = [
      { id: 'all' as const, label: t('All'), count: allItems.length },
      { id: 'active' as const, label: t('Active'), count: activeCount },
      { id: 'expired' as const, label: t('Expired'), count: expiredCount },
    ]

    return (
      <>
        <SectionPageLayout>
          <SectionPageLayout.Title>{t('Admin Keys')}</SectionPageLayout.Title>
          <SectionPageLayout.Actions>
            <Button
              size='sm'
              disabled={!catalog || atLimit || access.pending}
              onClick={() => setCreateOpen(true)}
            >
              <Plus data-icon='inline-start' />
              {t('Create access token')}
            </Button>
          </SectionPageLayout.Actions>
          <SectionPageLayout.Content>
            <div className='space-y-4 pb-6'>
              <p className='text-muted-foreground text-[13.5px] leading-relaxed'>
                {t(
                  'Use access tokens to call the dashboard API from scripts. Each token only has the permissions you select.'
                )}
              </p>

              <div className='grid gap-3 sm:grid-cols-3'>
                {summaryCards.map((card) => {
                  const Icon = card.icon
                  return (
                    <div
                      key={card.key}
                      className={cn(
                        'flex min-w-0 items-start justify-between gap-3 rounded-xl border px-4 py-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors',
                        card.cardClass
                      )}
                    >
                      <div className='min-w-0 flex-1'>
                        <span
                          className={cn(
                            'flex items-center gap-1.5 truncate text-xs font-medium',
                            card.titleClass
                          )}
                        >
                          <span
                            className={cn(
                              'size-1.5 shrink-0 rounded-full',
                              card.dotClass
                            )}
                            aria-hidden='true'
                          />
                          <span className='truncate'>{card.title}</span>
                        </span>
                        {access.list.isPending ? (
                          <>
                            <Skeleton className='mt-2.5 h-7 w-20' />
                            <Skeleton className='mt-2 h-3.5 w-28' />
                          </>
                        ) : (
                          <>
                            <div className='text-foreground mt-2 truncate text-[26px] leading-none font-semibold tracking-[-0.03em] tabular-nums'>
                              {card.value}
                            </div>
                            <p className='text-muted-foreground mt-2 truncate text-xs'>
                              {card.caption}
                            </p>
                          </>
                        )}
                      </div>
                      <span
                        className={cn(
                          'flex size-9 shrink-0 items-center justify-center rounded-lg',
                          card.iconBoxClass
                        )}
                        aria-hidden='true'
                      >
                        <Icon className='size-4 stroke-[1.8]' />
                      </span>
                    </div>
                  )
                })}
              </div>

              <div className='bg-card border-border overflow-hidden rounded-xl border shadow-[0_1px_2px_rgba(0,0,0,0.03)]'>
                <div className='bg-muted/20 border-border/70 flex flex-wrap items-center justify-between gap-2.5 border-b px-4 py-3'>
                  <div className='flex flex-1 flex-wrap items-center gap-2'>
                    <div className='relative w-full sm:w-60'>
                      <Search
                        className='text-muted-foreground/70 pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2'
                        aria-hidden='true'
                      />
                      <Input
                        value={searchQuery}
                        onChange={(event) => setSearchQuery(event.target.value)}
                        placeholder={t('Filter by name...')}
                        aria-label={t('Filter by name...')}
                        className='bg-background h-8 rounded-lg pl-8 text-xs shadow-none'
                      />
                    </div>
                    <div
                      role='group'
                      aria-label={t('Status')}
                      className='bg-muted/65 border-border/65 inline-flex items-center rounded-lg border p-0.5'
                    >
                      {filterOptions.map((opt) => {
                        const active = statusFilter === opt.id
                        return (
                          <button
                            key={opt.id}
                            type='button'
                            aria-pressed={active}
                            onClick={() => setStatusFilter(opt.id)}
                            className={cn(
                              'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-all',
                              active
                                ? 'bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                                : 'text-muted-foreground hover:text-foreground'
                            )}
                          >
                            <span>{opt.label}</span>
                            <span
                              className={cn(
                                'text-[11px] tabular-nums',
                                active
                                  ? 'text-muted-foreground'
                                  : 'text-muted-foreground/70'
                              )}
                            >
                              {opt.count}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                    {hasActiveFilter && (
                      <Button
                        type='button'
                        variant='ghost'
                        size='sm'
                        onClick={() => {
                          setSearchQuery('')
                          setStatusFilter('all')
                        }}
                        className='text-muted-foreground hover:text-foreground h-7 px-2 text-xs'
                      >
                        {t('Reset')}
                      </Button>
                    )}
                  </div>

                  {atLimit && catalog && (
                    <span className='rounded-full border border-amber-500/25 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300'>
                      {t('You can create up to {{count}} access tokens', {
                        count: catalog.max_tokens,
                      })}
                    </span>
                  )}
                </div>
                <div>{content}</div>
              </div>
            </div>
          </SectionPageLayout.Content>
        </SectionPageLayout>
        {dialogs}
      </>
    )
  }

  return (
    <>
      <Card data-card-hover='false'>
        <CardHeader>
          <CardTitle>{t('Access tokens')}</CardTitle>
          <CardDescription>
            {t(
              'Use access tokens to call the dashboard API from scripts. Each token only has the permissions you select.'
            )}
          </CardDescription>
          <CardAction className='flex flex-wrap justify-end gap-2'>
            <Button size='sm' variant='outline' onClick={() => setRecords({})}>
              {t('Access records')}
            </Button>
            <Button
              size='sm'
              disabled={!catalog || atLimit || access.pending}
              onClick={() => setCreateOpen(true)}
            >
              <Plus data-icon='inline-start' />
              {t('Create access token')}
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className='space-y-2'>
          {atLimit && catalog && (
            <p className='text-muted-foreground text-xs'>
              {t('You can create up to {{count}} access tokens', {
                count: catalog.max_tokens,
              })}
            </p>
          )}
          {content}
        </CardContent>
      </Card>
      {dialogs}
    </>
  )
}
