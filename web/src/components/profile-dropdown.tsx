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
import { useNavigate } from '@tanstack/react-router'
import {
  ChevronDown,
  Globe,
  LogOut,
  Monitor,
  Moon,
  Palette,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  User,
  Wallet,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfigDrawer } from '@/components/config-drawer'
import { LanguageDialog } from '@/components/language-dialog'
import { SignOutDialog } from '@/components/sign-out-dialog'
import { Button } from '@/components/ui/button'
import { UserGroupAvatar, UserGroupBadge } from '@/components/user-group-badge'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useThemeCustomization } from '@/context/theme-customization-provider'
import { useTheme } from '@/context/theme-provider'
import useDialogState from '@/hooks/use-dialog'
import { useInterfaceLanguage } from '@/hooks/use-interface-language'
import { useIsSidebarModuleVisible } from '@/hooks/use-sidebar-config'
import { useUserDisplay } from '@/hooks/use-user-display'
import { useUserGroupBadge } from '@/hooks/use-user-group-badges'
import { ROLE } from '@/lib/roles'
import { THEME_PRESETS, type ThemePreset } from '@/lib/theme-customization'
import { hasCustomBadgeVisual } from '@/lib/user-group-badge'
import { useAuthStore } from '@/stores/auth-store'

const avatarFallbackClassName = 'font-semibold text-white'

type ProfileDropdownProps = {
  variant?: 'icon' | 'sidebar'
  showThemeSettings?: boolean
}

export function ProfileDropdown(props: ProfileDropdownProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [open, setOpen] = useDialogState()
  const [languageDialogOpen, setLanguageDialogOpen] = useState(false)
  const [themeDrawerOpen, setThemeDrawerOpen] = useState(false)
  const user = useAuthStore((state) => state.auth.user)
  const { displayName, roleLabel } = useUserDisplay(user)
  const { currentLanguageLabel } = useInterfaceLanguage()
  const { theme, setTheme } = useTheme()
  const { customization, setPreset } = useThemeCustomization()
  const isSuperAdmin = user?.role === ROLE.SUPER_ADMIN
  const isWalletVisible = useIsSidebarModuleVisible('/wallet')
  const isSecurityVisible = useIsSidebarModuleVisible('/security')
  const isSidebarVariant = props.variant === 'sidebar'
  const canOpenThemeDrawer = props.showThemeSettings ?? isSidebarVariant
  const avatarName = user?.username || displayName
  const groupBadge = useUserGroupBadge(user?.group)
  const hasStyledGroupBadge = Boolean(
    user?.group && hasCustomBadgeVisual(groupBadge)
  )

  const themeLabels = {
    light: t('Light'),
    dark: t('Dark'),
    system: t('System'),
  } as const
  const themeLabel = themeLabels[theme]

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          render={
            isSidebarVariant ? (
              <Button
                variant='ghost'
                className='hover:bg-sidebar-accent/70 h-auto w-full justify-start gap-2.5 rounded-lg px-2 py-1.5 text-left'
              />
            ) : (
              <Button variant='ghost' className='relative size-6 p-0' />
            )
          }
        >
          <UserGroupAvatar
            name={avatarName}
            group={user?.group}
            className={
              isSidebarVariant ? 'size-7 shrink-0 rounded-[7px]' : 'size-6'
            }
            ringClassName={isSidebarVariant ? 'rounded-[10px]' : 'rounded-full'}
            gapClassName={
              isSidebarVariant
                ? 'bg-sidebar rounded-[8.5px]'
                : 'rounded-full p-[1px]'
            }
            fallbackClassName={`${avatarFallbackClassName} ${isSidebarVariant ? 'rounded-[7px] text-xs' : 'text-[11px]'}`}
          />
          {isSidebarVariant && (
            <>
              <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
                <span className='text-foreground truncate text-[13px] leading-tight font-medium'>
                  {displayName}
                </span>
                <span className='text-muted-foreground flex min-w-0 items-center gap-1.5 text-[11px] leading-tight'>
                  <span className='shrink-0'>{roleLabel}</span>
                  {user?.group &&
                    (hasStyledGroupBadge ? (
                      <UserGroupBadge group={String(user.group)} size='xs' />
                    ) : (
                      <>
                        <span aria-hidden='true' className='shrink-0'>
                          ·
                        </span>
                        <span className='truncate'>{String(user.group)}</span>
                      </>
                    ))}
                </span>
              </span>
              <ChevronDown
                className='text-muted-foreground size-3.5 shrink-0'
                aria-hidden='true'
              />
            </>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side={isSidebarVariant ? 'top' : 'bottom'}
          align={isSidebarVariant ? 'start' : 'end'}
          sideOffset={8}
          className='w-64 rounded-xl p-1.5'
        >
          <div className='flex items-center gap-2.5 px-2 py-1.5'>
            <UserGroupAvatar
              name={avatarName}
              group={user?.group}
              className='size-7 rounded-[7px]'
              ringClassName='rounded-[10px]'
              gapClassName='bg-popover rounded-[8.5px]'
              fallbackClassName={`${avatarFallbackClassName} rounded-[7px] text-xs`}
            />
            <div className='flex flex-1 flex-col gap-0.5 overflow-hidden'>
              <p className='text-foreground truncate text-sm font-medium'>
                {displayName}
              </p>
              <div className='flex min-w-0 items-center gap-1.5'>
                <span className='text-muted-foreground shrink-0 text-xs'>
                  {roleLabel}
                </span>
                {user?.group &&
                  (hasStyledGroupBadge ? (
                    <UserGroupBadge group={String(user.group)} size='xs' />
                  ) : (
                    <>
                      <span
                        aria-hidden='true'
                        className='text-muted-foreground shrink-0 text-xs'
                      >
                        ·
                      </span>
                      <span className='text-muted-foreground truncate text-xs'>
                        {String(user.group)}
                      </span>
                    </>
                  ))}
              </div>
            </div>
          </div>

          {!isSidebarVariant && (
            <>
              <DropdownMenuSeparator />

              <DropdownMenuItem onClick={() => navigate({ to: '/profile' })}>
                <User className='size-4' />
                {t('Profile')}
              </DropdownMenuItem>

              {isSecurityVisible && (
                <DropdownMenuItem onClick={() => navigate({ to: '/security' })}>
                  <ShieldCheck className='size-4' />
                  {t('Security & Access')}
                </DropdownMenuItem>
              )}

              {isWalletVisible && (
                <DropdownMenuItem onClick={() => navigate({ to: '/wallet' })}>
                  <Wallet className='size-4' />
                  {t('Wallet')}
                </DropdownMenuItem>
              )}

              {isSuperAdmin && (
                <DropdownMenuItem
                  onClick={() =>
                    navigate({
                      to: '/system-settings/site/$section',
                      params: { section: 'system-info' },
                    })
                  }
                >
                  <Settings className='size-4' />
                  {t('System Settings')}
                </DropdownMenuItem>
              )}
            </>
          )}

          <DropdownMenuSeparator />

          <DropdownMenuItem onClick={() => setLanguageDialogOpen(true)}>
            <Globe className='size-4' />
            <span className='flex-1 truncate'>{t('Language')}</span>
            <span className='text-muted-foreground text-xs'>
              {currentLanguageLabel}
            </span>
          </DropdownMenuItem>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Sun className='size-4' />
              <span className='flex-1 truncate'>{t('Appearance')}</span>
              <span className='text-muted-foreground text-xs'>
                {themeLabel}
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className='min-w-36'>
              <DropdownMenuRadioGroup
                value={theme}
                onValueChange={(value) =>
                  setTheme(value as 'light' | 'dark' | 'system')
                }
              >
                <DropdownMenuRadioItem value='light'>
                  <Sun className='size-4' />
                  {t('Light')}
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value='dark'>
                  <Moon className='size-4' />
                  {t('Dark')}
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value='system'>
                  <Monitor className='size-4' />
                  {t('System')}
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Palette className='size-4' />
              <span className='flex-1 truncate'>{t('Color preset')}</span>
              <span className='text-muted-foreground max-w-20 truncate text-xs'>
                {t(`preset.${customization.preset}`)}
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className='min-w-48'>
              <DropdownMenuRadioGroup
                value={customization.preset}
                onValueChange={(value) => setPreset(value as ThemePreset)}
              >
                {THEME_PRESETS.map((preset) => (
                  <DropdownMenuRadioItem
                    key={preset.value}
                    value={preset.value}
                  >
                    <span
                      aria-hidden='true'
                      className='ring-border size-3.5 shrink-0 rounded-full ring-1'
                      style={{
                        background:
                          preset.value === 'default'
                            ? 'linear-gradient(135deg, oklch(0.68 0.2 25) 0%, oklch(0.8 0.17 85) 33%, oklch(0.72 0.18 155) 66%, oklch(0.66 0.19 245) 100%)'
                            : `linear-gradient(135deg, ${preset.swatches[0]} 0%, ${preset.swatches[1] ?? preset.swatches[0]} 100%)`,
                      }}
                    />
                    <span className='truncate'>
                      {t(`preset.${preset.value}`)}
                    </span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              {canOpenThemeDrawer && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setThemeDrawerOpen(true)}>
                    <SlidersHorizontal className='size-4' />
                    {t('Theme Settings')}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          <DropdownMenuSeparator />

          <DropdownMenuItem variant='destructive' onClick={() => setOpen(true)}>
            <LogOut className='size-4' />
            {t('Sign out')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <SignOutDialog open={!!open} onOpenChange={setOpen} />
      <LanguageDialog
        open={languageDialogOpen}
        onOpenChange={setLanguageDialogOpen}
      />
      {canOpenThemeDrawer && (
        <ConfigDrawer
          open={themeDrawerOpen}
          onOpenChange={setThemeDrawerOpen}
          showTrigger={false}
        />
      )}
    </>
  )
}
