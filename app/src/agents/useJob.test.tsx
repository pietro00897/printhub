import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Job } from '../domain/types'

const m = vi.hoisted(() => ({ getJob: vi.fn(), watchJob: vi.fn(), emit: null as ((j: Job) => void) | null, unwatch: vi.fn() }))
vi.mock('./jobsClient', () => ({ getJob: m.getJob, watchJob: m.watchJob }))

import { useJob } from './useJob'

const job = (status: Job['status']) => ({ id: 'j1', status }) as Job

beforeEach(() => {
  m.getJob.mockReset().mockResolvedValue(job('queued'))
  m.unwatch.mockReset()
  m.watchJob.mockReset().mockImplementation((_id: string, cb: (j: Job) => void) => { m.emit = cb; return m.unwatch })
})

test('carrega o job e acompanha as atualizações', async () => {
  const { result } = renderHook(() => useJob('j1'))
  await act(async () => {})
  expect(result.current?.status).toBe('queued')
  act(() => m.emit?.(job('running')))
  expect(result.current?.status).toBe('running')
})

test('sem id não consulta; ao desmontar cancela a assinatura', async () => {
  const none = renderHook(() => useJob(null))
  expect(none.result.current).toBeNull()
  expect(m.watchJob).not.toHaveBeenCalled()
  const { unmount } = renderHook(() => useJob('j1'))
  await act(async () => {})
  unmount()
  expect(m.unwatch).toHaveBeenCalled()
})

test('getJob inicial atrasado não sobrescreve uma atualização mais nova', async () => {
  let resolveInitial: (j: Job) => void = () => {}
  m.getJob.mockReset().mockReturnValue(new Promise<Job>((r) => (resolveInitial = r)))
  const { result } = renderHook(() => useJob('j1'))
  act(() => m.emit?.(job('done')))
  expect(result.current?.status).toBe('done')
  await act(async () => resolveInitial(job('queued')))
  expect(result.current?.status).toBe('done')
})

test('um estado final nunca é substituído por um não final', async () => {
  const { result } = renderHook(() => useJob('j1'))
  await act(async () => {})
  act(() => m.emit?.(job('failed')))
  act(() => m.emit?.(job('running')))
  expect(result.current?.status).toBe('failed')
})
