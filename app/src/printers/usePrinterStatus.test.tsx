import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const m = vi.hoisted(() => ({ listStatus: vi.fn(), watchStatus: vi.fn(), online: true, push: null as null | ((s: unknown) => void), unwatch: vi.fn() }))
vi.mock('./printersClient', () => ({ listStatus: m.listStatus, watchStatus: m.watchStatus }))
vi.mock('../app/useOnline', () => ({ useOnline: () => m.online }))

import { usePrinterStatus } from './usePrinterStatus'

beforeEach(() => {
  vi.useFakeTimers()
  m.online = true
  m.unwatch.mockReset()
  m.listStatus.mockReset().mockResolvedValue([{ printerId: 'p1', state: 'idle' }])
  m.watchStatus.mockReset().mockImplementation((cb: (s: unknown) => void) => { m.push = cb; return m.unwatch })
})
afterEach(() => vi.useRealTimers())

test('carrega, aplica Realtime e cancela ao desmontar', async () => {
  const { result, unmount } = renderHook(() => usePrinterStatus())
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(result.current.statuses.get('p1')?.state).toBe('idle')
  act(() => m.push?.({ printerId: 'p1', state: 'printing' }))
  expect(result.current.statuses.get('p1')?.state).toBe('printing')
  unmount()
  expect(m.unwatch).toHaveBeenCalled()
})

test('offline: nada consultado', async () => {
  m.online = false
  const { result } = renderHook(() => usePrinterStatus())
  await act(async () => { await vi.advanceTimersByTimeAsync(40_000) })
  expect(result.current.statuses.size).toBe(0)
  expect(m.listStatus).not.toHaveBeenCalled()
})

test('erro vira mensagem', async () => {
  m.listStatus.mockRejectedValue(new Error('JWT expired'))
  const { result } = renderHook(() => usePrinterStatus())
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(result.current.error).toBe('Sua sessão expirou. Entre de novo.')
})

test('erro desconhecido em inglês vira frase em português', async () => {
  m.listStatus.mockRejectedValue(new Error('upstream connect error'))
  const { result } = renderHook(() => usePrinterStatus())
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(result.current.error).toBe('Não consegui atualizar o estado das impressoras. Tente de novo em instantes.')
})
