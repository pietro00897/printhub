import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const m = vi.hoisted(() => ({ list: vi.fn(), watch: vi.fn(), cb: null as (() => void) | null, off: vi.fn(), online: true }))
vi.mock('./printersClient', () => ({ listPendingDeductions: m.list, watchHistory: m.watch }))
vi.mock('../app/useOnline', () => ({ useOnline: () => m.online }))

import { notifyPendingChanged, PENDING_POLL_MS, usePendingDeductions } from './usePendingDeductions'

beforeEach(() => {
  vi.useFakeTimers()
  m.online = true
  m.list.mockReset().mockResolvedValue([{ id: 'h1' }])
  m.off.mockReset()
  m.watch.mockReset().mockImplementation((cb: () => void) => { m.cb = cb; return m.off })
})
afterEach(() => vi.useRealTimers())

test('carrega, recarrega no Realtime, no aviso interno e no polling; limpa ao desmontar', async () => {
  const { result, unmount } = renderHook(() => usePendingDeductions())
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(result.current).toEqual([{ id: 'h1' }])
  m.list.mockResolvedValue([])
  await act(async () => { m.cb?.() })
  expect(result.current).toEqual([])
  m.list.mockResolvedValue([{ id: 'h2' }])
  await act(async () => { notifyPendingChanged() })
  expect(result.current).toEqual([{ id: 'h2' }])
  m.list.mockClear()
  await act(async () => { await vi.advanceTimersByTimeAsync(PENDING_POLL_MS) })
  expect(m.list).toHaveBeenCalledTimes(1)
  unmount()
  expect(m.off).toHaveBeenCalled()
  m.list.mockClear()
  await act(async () => { await vi.advanceTimersByTimeAsync(PENDING_POLL_MS * 2); notifyPendingChanged() })
  expect(m.list).not.toHaveBeenCalled()
})

test('offline: não consulta', async () => {
  m.online = false
  const { result } = renderHook(() => usePendingDeductions())
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(m.list).not.toHaveBeenCalled()
  expect(result.current).toEqual([])
})
