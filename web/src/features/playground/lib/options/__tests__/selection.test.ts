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
import { expect, test } from 'vitest'

import { getGroupFallback } from '../playground-option-utils'

const locked = { label: 'Default', value: 'default', ratio: 1, locked: true }
const active = { label: 'Basic', value: 'basic', ratio: 1 }

test('replaces a locked saved group with a usable group', () => {
  expect(getGroupFallback([locked, active], 'default')).toBe('basic')
  expect(getGroupFallback([locked, active], 'basic')).toBeNull()
})

test('clears an unusable group when no choices remain', () => {
  expect(getGroupFallback([locked], 'default')).toBe('')
  expect(getGroupFallback([], 'default')).toBe('')
  expect(getGroupFallback([locked], '')).toBeNull()
})
