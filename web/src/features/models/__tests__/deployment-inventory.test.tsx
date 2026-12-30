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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { CreateDeploymentDrawer } from '../components/dialogs/create-deployment-drawer'

function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <CreateDeploymentDrawer open onOpenChange={vi.fn()} />
    </QueryClientProvider>
  )
  return userEvent.setup()
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('deployment inventory', () => {
  it('distinguishes a failed load from an empty inventory and retries', async () => {
    vi.spyOn(api, 'get')
      .mockResolvedValueOnce({
        data: { success: false, message: 'unavailable' },
      })
      .mockResolvedValueOnce({
        data: { success: true, data: { hardware_types: [] } },
      })
    const user = mount()
    expect(
      await screen.findByText('Failed to load hardware inventory.')
    ).toBeInTheDocument()
    expect(
      screen.queryByText('No hardware is currently available.')
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(
      await screen.findByText('No hardware is currently available.')
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled()
  })

  it('invalidates a stale location and preserves regional identifiers when deploying', async () => {
    const get = vi.spyOn(api, 'get').mockImplementation(async (url, config) => {
      if (url.endsWith('hardware-types')) {
        return {
          data: {
            success: true,
            data: {
              hardware_types: [
                {
                  id: 203,
                  name: 'Network',
                  available: true,
                  available_count: 6,
                  min_gpus: 1,
                  max_gpus: 4,
                },
                {
                  id: 'gpu_1x_a6000',
                  name: 'Regional',
                  location: 'US',
                  available: true,
                  available_count: 3,
                  min_gpus: 1,
                  max_gpus: 1,
                },
                {
                  id: 905,
                  name: 'Empty',
                  available: false,
                  available_count: 0,
                  min_gpus: 1,
                  max_gpus: 1,
                },
              ],
            },
          },
        }
      }
      if (url.endsWith('available-replicas')) {
        return {
          data: {
            success: true,
            data: {
              replicas: [
                {
                  location_id: 3,
                  location_name: 'Canada',
                  available_count:
                    (config?.params as { gpu_count?: number } | undefined)
                      ?.gpu_count === 1
                      ? 2
                      : 0,
                },
              ],
            },
          },
        }
      }
      return { data: { success: true, data: { available: true } } }
    })
    const post = vi.spyOn(api, 'post').mockResolvedValue({
      data: {
        success: true,
        data: { estimated_cost: 3.5, currency: 'USDC' },
      },
    })
    const user = mount()
    const hardware = screen.getByRole('combobox', { name: 'Hardware type' })
    await waitFor(() => expect(hardware).toBeEnabled())
    await user.click(hardware)
    expect(
      await screen.findByRole('option', { name: /Empty.*Available 0/ })
    ).toHaveAttribute('aria-disabled', 'true')
    await user.click(
      screen.getByRole('option', { name: /Network.*Available 6/ })
    )
    const location = screen.getByRole('combobox', {
      name: 'Deployment location',
    })
    await waitFor(() => expect(location).toBeEnabled())
    await user.click(location)
    await user.click(
      await screen.findByRole('option', { name: /Canada.*Available 2/ })
    )
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/api/deployments/price-estimation',
        expect.objectContaining({ hardware_id: 203, location_ids: [3] })
      )
    )
    expect(await screen.findByText(/3\.5.*USDC/)).toBeInTheDocument()
    const gpu = screen.getByRole('spinbutton', { name: 'GPU count' })
    await user.clear(gpu)
    await user.type(gpu, '2')
    expect(
      await screen.findByText('No replicas are available for this GPU count.')
    ).toBeInTheDocument()
    expect(location).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled()
    await user.click(hardware)
    await user.click(await screen.findByRole('option', { name: /Regional US/ }))
    expect(location).toHaveValue('US')
    expect(gpu).toHaveValue(1)
    await user.type(
      screen.getByRole('textbox', { name: 'Container name' }),
      'test'
    )
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/api/deployments/',
        expect.objectContaining({
          hardware_id: 'gpu_1x_a6000',
          location_ids: ['US'],
          gpus_per_container: 1,
        })
      )
    )
    expect(get).not.toHaveBeenCalledWith(
      '/api/deployments/available-replicas',
      expect.objectContaining({
        params: expect.objectContaining({ hardware_id: 'gpu_1x_a6000' }),
      })
    )
  })
})
