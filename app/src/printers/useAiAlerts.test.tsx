import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const m = vi.hoisted(() => ({ list: vi.fn(), listOpen: vi.fn(), watch: vi.fn(), cb: null as (() => void) | null, off: vi.fn(), online: true }))
vi.mock('./aiClient', () => ({ listAlerts: m.list, listOpenAlerts: m.listOpen, watchAlerts: m.watch }))
vi.mock('../app/useOnline', () => ({ useOnline: () => m.online }))

import { ALERTS_POLL_MS, notifyAlertsChanged, useAiAlerts } from './useAiAlerts'

beforeEach(() => {
  vi.useFakeTimers()
  m.online = true
  m.list.mockReset().mockResolvedValue([{ id: 'a', status: 'open' }, { id: 'b', status: 'paused' }])
  m.listOpen.mockReset().mockResolvedValue([{ id: 'o', status: 'open' }])
  m.off.mockReset()
  m.watch.mockReset().mockImplementation((cb: () => void) => { m.cb = cb; return m.off })
})
afterEach(() => vi.useRealTimers())

test('com printerId lista os 20 da impressora e separa os abertos; recarrega em Realtime, aviso e polling', async () => {
  const { result, unmount } = renderHook(() => useAiAlerts('p1'))
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(m.list).toHaveBeenCalledWith('p1', 20)
  expect(result.current.alerts).toHaveLength(2)
  expect(result.current.open.map((a) => a.id)).toEqual(['a'])
  m.list.mockResolvedValue([])
  await act(async () => { notifyAlertsChanged() })
  expect(result.current.alerts).toEqual([])
  m.list.mockClear()
  await act(async () => { m.cb?.(); await vi.advanceTimersByTimeAsync(ALERTS_POLL_MS) })
  expect(m.list).toHaveBeenCalledTimes(2)
  unmount()
  expect(m.off).toHaveBeenCalled()
})

test('sem printerId lista só os abertos de todas', async () => {
  const { result } = renderHook(() => useAiAlerts())
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(m.listOpen).toHaveBeenCalled()
  expect(result.current.open.map((a) => a.id)).toEqual(['o'])
})

test('offline: não consulta', async () => {
  m.online = false
  const { result } = renderHook(() => useAiAlerts())
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(m.listOpen).not.toHaveBeenCalled()
  expect(result.current.alerts).toEqual([])
})

test('open ignora alertas abertos há mais de 2 h (órfãos), mas a lista de histórico os mantém', async () => {
  const old = new Date(Date.now() - 3 * 3600_000).toISOString()
  const fresh = new Date(Date.now() - 60_000).toISOString()
  m.list.mockResolvedValue([{ id: 'velho', status: 'open', createdAt: old }, { id: 'novo', status: 'open', createdAt: fresh }])
  const { result } = renderHook(() => useAiAlerts('p1'))
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(result.current.alerts).toHaveLength(2)
  expect(result.current.open.map((a) => a.id)).toEqual(['novo'])
})
