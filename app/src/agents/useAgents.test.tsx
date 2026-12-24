import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const m = vi.hoisted(() => ({ listAgents: vi.fn(), online: true }))
vi.mock('./agentsClient', () => ({ listAgents: m.listAgents }))
vi.mock('../app/useOnline', () => ({ useOnline: () => m.online }))

import { useAgents } from './useAgents'

beforeEach(() => {
  vi.useFakeTimers()
  m.online = true
  m.listAgents.mockReset().mockResolvedValue([{ id: 'a1' }])
})
afterEach(() => vi.useRealTimers())

test('carrega e repete a cada 15 s', async () => {
  const { result } = renderHook(() => useAgents())
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(result.current.agents).toHaveLength(1)
  expect(m.listAgents).toHaveBeenCalledTimes(1)
  await act(async () => { await vi.advanceTimersByTimeAsync(15_000) })
  expect(m.listAgents).toHaveBeenCalledTimes(2)
})

test('offline: lista vazia e nenhuma consulta', async () => {
  m.online = false
  const { result } = renderHook(() => useAgents())
  await act(async () => { await vi.advanceTimersByTimeAsync(20_000) })
  expect(result.current.agents).toEqual([])
  expect(result.current.online).toBe(false)
  expect(m.listAgents).not.toHaveBeenCalled()
})

test('erro vira mensagem', async () => {
  m.listAgents.mockRejectedValue(new Error('Erro do servidor'))
  const { result } = renderHook(() => useAgents())
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(result.current.error).toBe('Não consegui carregar os agentes. Erro do servidor')
})

test('falha de rede: mensagem de internet, sem inglês', async () => {
  m.listAgents.mockRejectedValue(new TypeError('Failed to fetch'))
  const { result } = renderHook(() => useAgents())
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(result.current.error).toBe('Não consegui carregar os agentes. Confira a internet.')
  expect(result.current.agents).toEqual([])
})
