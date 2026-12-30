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
import { fireEvent, render, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'

import { CustomOAuthIcon } from '../custom-oauth-icon'

test.each(['gitlab', 'SiGithub'])(
  'resolves %s to a decorative provider icon',
  async (icon) => {
    const { container } = render(<CustomOAuthIcon icon={icon} />)
    await waitFor(() =>
      expect(
        container.querySelector('svg:not(.lucide-link-2)')
      ).toBeInTheDocument()
    )
    expect(container.querySelector('svg')).toHaveAttribute(
      'aria-hidden',
      'true'
    )
  }
)

test('only fetches HTTPS images without user information or referrers and falls back on failure', () => {
  const { container, rerender } = render(
    <CustomOAuthIcon icon='https://example.org/logo.png' />
  )
  const image = container.querySelector('img')
  if (!image) throw new Error('Expected the configured provider image')
  expect(image).toHaveAttribute('referrerpolicy', 'no-referrer')
  expect(image).toHaveAttribute('alt', '')
  fireEvent.error(image)
  expect(container.querySelector('svg')).toBeInTheDocument()
  for (const icon of [
    'https://foo@example.org/',
    'http://example.org',
    'data:image/png,abc',
    'invalid',
  ]) {
    rerender(<CustomOAuthIcon icon={icon} />)
    expect(container.querySelector('img')).not.toBeInTheDocument()
    expect(container.querySelector('svg')).toBeInTheDocument()
  }
})
