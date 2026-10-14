import { renderHook, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'

const m = vi.hoisted(() => ({ listHistory: vi.fn() }))
vi.mock('./printersClient', () => ({ listHistory: m.listHistory }))

import { usePrintHistory } from './usePrintHistory'

test('carrega o histórico da impressora', async () => {
  m.listHistory.mockResolvedValue([{ id: 'h1' }])
  const { result } = renderHook(() => usePrintHistory('p1'))
  expect(result.current.loading).toBe(true)
  await waitFor(() => expect(result.current.history).toHaveLength(1))
  expect(m.listHistory).toHaveBeenCalledWith('p1', 20)
  expect(result.current.loading).toBe(false)
})

test('erro vira mensagem', async () => {
  m.listHistory.mockRejectedValue(new Error('x'))
  const { result } = renderHook(() => usePrintHistory('p1'))
  await waitFor(() => expect(result.current.error).toBe('x'))
})

test('sem impressora não consulta', () => {
  m.listHistory.mockClear()
  const { result } = renderHook(() => usePrintHistory(undefined))
  expect(result.current.loading).toBe(false)
  expect(m.listHistory).not.toHaveBeenCalled()
})
