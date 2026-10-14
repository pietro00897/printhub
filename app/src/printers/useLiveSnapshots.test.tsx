import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const m = vi.hoisted(() => {
  const state = { onFrame: null as ((msg: unknown) => void) | null, subscribeCb: null as ((s: string) => void) | null }
  const channel = {
    on: vi.fn((_t: string, _f: unknown, cb: (msg: unknown) => void) => { state.onFrame = cb; return channel }),
    subscribe: vi.fn((cb: (s: string) => void) => { state.subscribeCb = cb; return channel }),
    send: vi.fn().mockResolvedValue('ok'),
  }
  return {
    state,
    channel,
    supabase: {
      channel: vi.fn(() => channel),
      removeChannel: vi.fn(),
      auth: { getSession: vi.fn(async () => ({ data: { session: { user: { id: 'u1' } } } })) },
    },
  }
})
vi.mock('../cloud/supabase', () => ({ supabase: m.supabase }))

import { useLiveSnapshots } from './useLiveSnapshots'

const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })

beforeEach(() => {
  vi.useFakeTimers()
  m.supabase.channel.mockClear()
  m.supabase.removeChannel.mockClear()
  m.channel.send.mockClear()
  m.channel.subscribe.mockClear()
})
afterEach(() => vi.useRealTimers())

test('entra no canal privado do dono, manda viewing a cada 10 s, recebe frames e sai ao desmontar', async () => {
  const { result, unmount } = renderHook(() => useLiveSnapshots('p1', true))
  await flush()
  expect(m.supabase.channel).toHaveBeenCalledWith('printer:u1:p1', { config: { private: true } })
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

test('dois usos do mesmo tópico dividem um canal; ele só sai quando o último desmonta', async () => {
  const a = renderHook(() => useLiveSnapshots('p1', true))
  await flush()
  act(() => m.state.subscribeCb?.('SUBSCRIBED'))
  const b = renderHook(() => useLiveSnapshots('p1', true))
  await flush()
  expect(m.supabase.channel).toHaveBeenCalledTimes(1)
  expect(m.channel.subscribe).toHaveBeenCalledTimes(1)
  a.unmount()
  expect(m.supabase.removeChannel).not.toHaveBeenCalled()
  act(() => m.state.onFrame?.({ payload: { jpegBase64: 'BBB' } }))
  expect(b.result.current?.src).toBe('data:image/jpeg;base64,BBB')
  b.unmount()
  expect(m.supabase.removeChannel).toHaveBeenCalledTimes(1)
})

test('desmontar antes de saber o uid não abre canal', async () => {
  const { unmount } = renderHook(() => useLiveSnapshots('p1', true))
  unmount()
  await flush()
  expect(m.supabase.channel).not.toHaveBeenCalled()
})

test('desabilitado: não entra no canal', async () => {
  renderHook(() => useLiveSnapshots('p1', false))
  await flush()
  expect(m.supabase.channel).not.toHaveBeenCalled()
})
