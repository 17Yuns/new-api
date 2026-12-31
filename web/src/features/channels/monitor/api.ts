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
import { api } from '@/lib/api'
import { authRequestOptions, authResult } from '@/lib/secure-verification'
import { requireServerSuccess } from '@/lib/server-error-message'

import type { TracePolicy } from '../lib/trace-policy'
import type {
  ActivityReport,
  TraceAccess,
  TraceDetails,
  TracePage,
  TraceSearch,
} from './types'

const path = '/api/channel/traces'
type Response<T> = { success: boolean; data: T }

export const traceQueryOptions = {
  retry: false,
  gcTime: 0,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: false,
  meta: { errorToast: false, redirectOnServerError: false },
}

export async function getChannelActivity(
  signal: AbortSignal
): Promise<ActivityReport> {
  const result = await api.get<Response<ActivityReport>>(
    '/api/channel/activity',
    { ...authRequestOptions, disableDuplicate: true, signal }
  )
  return requireServerSuccess(result.data).data
}

export function openTraceAccess(
  proof: string,
  signal: AbortSignal
): Promise<TraceAccess> {
  return authResult<TraceAccess>(
    api.post(`${path}/session`, undefined, {
      ...authRequestOptions,
      signal,
      headers: { 'X-Security-Proof': proof },
    })
  )
}

export async function closeTraceAccess(access: string): Promise<void> {
  await api.post(`${path}/close`, undefined, {
    ...authRequestOptions,
    skipAuthRefresh: true,
    headers: { 'X-Trace-Access': access },
  })
}

export async function getTraces(
  access: string,
  params: TraceSearch,
  signal: AbortSignal
): Promise<TracePage> {
  const result = await api.get<Response<TracePage>>(path, {
    ...authRequestOptions,
    disableDuplicate: true,
    signal,
    params,
    headers: { 'X-Trace-Access': access },
  })
  return requireServerSuccess(result.data).data
}

export async function getTrace(
  access: string,
  id: string,
  signal: AbortSignal
): Promise<TraceDetails> {
  const result = await api.get<Response<TraceDetails>>(
    `${path}/${encodeURIComponent(id)}`,
    {
      ...authRequestOptions,
      disableDuplicate: true,
      signal,
      headers: { 'X-Trace-Access': access },
    }
  )
  return requireServerSuccess(result.data).data
}

export async function saveTracePolicy(
  access: string,
  policy: TracePolicy,
  proof: string,
  signal: AbortSignal
): Promise<TracePolicy> {
  const result = await api.post<Response<TracePolicy>>(
    `${path}/settings`,
    policy,
    {
      ...authRequestOptions,
      signal,
      headers: { 'X-Trace-Access': access, 'X-Security-Proof': proof },
    }
  )
  return requireServerSuccess(result.data).data
}
