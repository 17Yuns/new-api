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
import type { TracePolicy } from '../lib/trace-policy'

export type ChannelActivity = {
  active: number
  started: number
  succeeded: number
  failed: number
  cancelled: number
  rejected: number
  retries: number
  duration_ms: number
  response_bytes: number
}
export type ActivityReport = {
  channels: Record<number, ChannelActivity>
  dropped: number
}
export type TraceAccess = {
  access: string
  expires_ms: number
}
export type TraceStatus =
  | 'running'
  | 'success'
  | 'failed'
  | 'rejected'
  | 'cancelled'
  | 'interrupted'
export type TraceSearch = {
  request_id?: string
  model?: string
  user_id?: string
  channel_id?: string
  status?: TraceStatus | ''
  before?: string
}
export type RelayAttempt = {
  number: number
  channel_id: number
  channel_name: string
  provider: string
  host?: string
  model?: string
  started_ms: number
  duration_ms: number
  status: TraceStatus
  http_status?: number
  upstream_status?: number
}
export type TraceRow = {
  request_id: string
  user_id: number
  token_id: number
  model: string
  route: string
  started_ms: number
  updated_ms: number
  finished_ms: number
  first_byte_ms: number
  http_status: number
  status: TraceStatus
  stream: boolean
  request_bytes: number
  response_bytes: number
  attempts: RelayAttempt[]
  redacted: boolean
}
export type TraceDetails = TraceRow & {
  payload_status: 'available' | 'disabled' | 'restricted' | 'unavailable'
  payload?: {
    request_headers: Record<string, string[]> | null
    response_headers: Record<string, string[]> | null
    request_body: string
    response_body: string
    request_omitted?: string
    response_omitted?: string
  }
}
export type TracePage = {
  items: TraceRow[]
  before: string
  policy: TracePolicy
}
