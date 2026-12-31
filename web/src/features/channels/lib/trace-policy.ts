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
import { z } from 'zod'

export const tracePolicySchema = z.object({
  revision: z.number().int().nonnegative(),
  enabled: z.boolean(),
  capture: z.boolean(),
  redact: z.boolean(),
  retention_hours: z.number().int().min(1).max(720),
  body_kib: z.number().int().min(1).max(256),
})
export type TracePolicy = z.infer<typeof tracePolicySchema>

const optionalId = z
  .string()
  .trim()
  .regex(/^(?:[1-9]\d{0,14})?$/)
export const traceFiltersSchema = z.object({
  channel_id: optionalId,
  user_id: optionalId,
  model: z.string().trim().max(191),
  request_id: z
    .string()
    .trim()
    .regex(/^[\w-]{0,64}$/),
  status: z.enum([
    '',
    'running',
    'success',
    'failed',
    'rejected',
    'cancelled',
    'interrupted',
  ]),
})
