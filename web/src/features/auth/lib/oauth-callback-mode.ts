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

const OAUTH_POPUP_FLOW_KEY_PREFIX = 'oauth_popup_flow:'

export function rememberOAuthLoginRedirect(
  state: string,
  redirect?: string
): void {
  if (!redirect) return
  try {
    window.sessionStorage.setItem(`oauth_login_redirect:${state}`, redirect)
  } catch {
    // Login can still complete using the default destination.
  }
}

export function consumeOAuthLoginRedirect(state: string): string | null {
  try {
    const key = `oauth_login_redirect:${state}`
    const redirect = window.sessionStorage.getItem(key)
    window.sessionStorage.removeItem(key)
    return redirect
  } catch {
    return null
  }
}

/** Minimal shape of `sessionStorage`, kept structural so tests can fake it. */
export interface OAuthModeStorage {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
}

/** Minimal owner shape for safely accessing `sessionStorage`. */
export interface OAuthSessionStorageOwner {
  readonly sessionStorage: OAuthModeStorage
}

/** Minimal shape of `window.opener`. */
export interface OAuthModeOpener {
  closed: boolean
}

export interface OAuthCallbackModeContext {
  opener: OAuthModeOpener | null | undefined
  storage: OAuthModeStorage | null | undefined
}

export type OAuthCallbackMode = 'login' | 'bind' | 'verify'

/**
 * Access `sessionStorage` without letting browser privacy settings crash the
 * OAuth page or binding action.
 */
export function getOAuthSessionStorage(
  owner: OAuthSessionStorageOwner | null | undefined
): OAuthModeStorage | null {
  try {
    return owner?.sessionStorage ?? null
  } catch {
    return null
  }
}

/**
 * Stamp a freshly opened, still same-origin popup as an OAuth popup flow.
 * Call this before navigating the popup to the provider.
 */
export function markOAuthPopup(
  storage: OAuthModeStorage | null | undefined,
  provider: string,
  state: string,
  intent: 'bind' | 'verify',
  channel?: string
): boolean {
  if (!storage || !provider || !state) return false

  try {
    const key = `${OAUTH_POPUP_FLOW_KEY_PREFIX}${provider}`
    const marker = JSON.stringify({ state, intent, channel })
    storage.setItem(key, marker)
    return storage.getItem(key) === marker
  } catch {
    return false
  }
}

// COOP may detach the opener while preserving this tab's sessionStorage.
// Only the original popup has the random return channel for this exact state.
export function resolveOAuthCallbackMode(
  provider: string,
  state: string,
  { opener, storage }: OAuthCallbackModeContext
): { mode: OAuthCallbackMode; channel?: string } {
  const login = { mode: 'login' } as const
  if (!storage || !provider || !state) return login

  try {
    const value = storage.getItem(`${OAUTH_POPUP_FLOW_KEY_PREFIX}${provider}`)
    if (!value) return login
    const marker: unknown = JSON.parse(value)
    if (
      !marker ||
      typeof marker !== 'object' ||
      !('state' in marker) ||
      marker.state !== state ||
      !('intent' in marker) ||
      (marker.intent !== 'bind' && marker.intent !== 'verify')
    ) {
      return login
    }
    if (opener && !opener.closed) return { mode: marker.intent }
    if (
      'channel' in marker &&
      typeof marker.channel === 'string' &&
      /^oauth-popup:[a-f0-9]{32}$/.test(marker.channel)
    ) {
      return { mode: marker.intent, channel: marker.channel }
    }
  } catch {
    return login
  }
  return login
}
