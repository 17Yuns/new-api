import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'

import { usePricingData } from '../hooks/use-pricing-data'

vi.mock('@/hooks/use-status', () => ({ useStatus: () => ({}) }))

afterEach(() => {
  vi.restoreAllMocks()
  useAuthStore.getState().auth.reset()
})

it('loads the new membership price when the viewer changes groups', async () => {
  const auth = useAuthStore.getState().auth
  const user = { id: 42, username: 'viewer', role: 1 }
  auth.setUser({ ...user, group: 'vip' })
  vi.spyOn(api, 'get')
    .mockResolvedValueOnce({
      data: { success: true, group_ratio: { default: 0.8 } },
    })
    .mockResolvedValueOnce({
      data: { success: true, group_ratio: { default: 1 } },
    })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const view = renderHook(() => usePricingData(), {
    wrapper: (props: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        {props.children}
      </QueryClientProvider>
    ),
  })
  try {
    await waitFor(() =>
      expect(view.result.current.groupRatio.default).toBe(0.8)
    )
    act(() => auth.setUser({ ...user, group: 'default' }))
    await waitFor(() => expect(view.result.current.groupRatio.default).toBe(1))
  } finally {
    view.unmount()
    client.clear()
  }
})
