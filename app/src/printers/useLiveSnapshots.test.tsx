import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const m = vi.hoisted(() => {
  const state = { onFrame: null as ((msg: unknown) => void) | null, subscribeCb: null as ((s: string) => void) | null }
  const channel = {
    on: vi.fn((_t: string, _f: unknown, cb: (msg: unknown) => void) => { state.onFrame = cb; return channel }),
    subscribe: vi.fn((cb: (s: string) => void) => { state.subscribeCb = cb; return channel }),
    send: vi.fn().mockResolvedValue('ok'),
  }
  return { state, channel, supabase: { channel: vi.fn(() => channel), removeChannel: vi.fn() } }
})
vi.mock('../cloud/supabase', () => ({ supabase: m.supabase }))

import { useLiveSnapshots } from './useLiveSnapshots'

beforeEach(() => {
  vi.useFakeTimers()
  m.supabase.channel.mockClear()
  m.supabase.removeChannel.mockClear()
  m.channel.send.mockClear()
})
afterEach(() => vi.useRealTimers())

test('entra no canal privado, manda viewing a cada 10 s, recebe frames e sai ao desmontar', () => {
  const { result, unmount } = renderHook(() => useLiveSnapshots('p1', true))
  expect(m.supabase.channel).toHaveBeenCalledWith('printer:p1', { config: { private: true } })
  act(() => m.state.subscribeCb?.('SUBSCRIBED'))
  expect(m.channel.send).toHaveBeenCalledTimes(1)
  expect(m.channel.send.mock.calls[0][0]).toMatchObject({ type: 'broadcast', event: 'viewing' })
  act(() => { vi.advanceTimersByTime(10_000) })
  expect(m.channel.send).toHaveBeenCalledTimes(2)
  expect(result.current).toBeNull()
  act(() => m.state.onFrame?.({ payload: { jpegBase64: 'AAA', at: '2026-10-14T10:00:00.000Z' } }))
  expect(result.current?.src).toBe('data:image/jpeg;base64,AAA')
  expect(result.current?.at).toBe(Date.parse('2026-10-14T10:00:00.000Z'))
  unmount()
  expect(m.supabase.removeChannel).toHaveBeenCalledWith(m.channel)
  act(() => { vi.advanceTimersByTime(30_000) })
  expect(m.channel.send).toHaveBeenCalledTimes(2)
})

test('desabilitado: não entra no canal', () => {
  renderHook(() => useLiveSnapshots('p1', false))
  expect(m.supabase.channel).not.toHaveBeenCalled()
})
