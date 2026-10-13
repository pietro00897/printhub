import { act, render, screen } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import type { RemoteStore } from '../sync/types'
import { SYNC_LABELS, SyncProvider, useSync } from './SyncProvider'

const state = vi.hoisted(() => ({ calls: 0, active: 0, maxActive: 0, releases: [] as Array<() => void>, fail: false }))

vi.mock('../sync/syncEngine', () => ({
  syncOnce: () => {
    state.calls++
    state.active++
    state.maxActive = Math.max(state.maxActive, state.active)
    return new Promise((resolve, reject) => {
      state.releases.push(() => {
        state.active--
        if (state.fail) reject(new Error('boom'))
        else resolve({ pushed: 0, pulled: 0 })
      })
    })
  },
}))

const remote: RemoteStore = { push: async () => {}, pullSince: async () => [] }

let request: () => Promise<void> = async () => {}
function Probe() {
  const { status, requestSync } = useSync()
  request = requestSync
  return <p role="status">{SYNC_LABELS[status]}</p>
}

beforeEach(() => {
  state.calls = 0
  state.active = 0
  state.maxActive = 0
  state.releases = []
  state.fail = false
})

test('pedido de sync durante uma execução roda de novo depois, sem concorrência', async () => {
  render(<SyncProvider remote={remote}><Probe /></SyncProvider>)
  expect(state.calls).toBe(1)
  act(() => { void request() })
  act(() => { void request() })
  expect(state.calls).toBe(1)
  await act(async () => { state.releases[0]() })
  expect(state.calls).toBe(2)
  await act(async () => { state.releases[1]() })
  expect(state.calls).toBe(2)
  expect(state.maxActive).toBe(1)
  expect(screen.getByRole('status')).toHaveTextContent('Sincronizado')
})

test('falha no remoto mostra erro de sincronização', async () => {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  state.fail = true
  render(<SyncProvider remote={remote}><Probe /></SyncProvider>)
  await act(async () => { state.releases[0]() })
  expect(screen.getByRole('status')).toHaveTextContent('Erro ao sincronizar')
  expect(spy).toHaveBeenCalledWith('Falha na sincronização', expect.any(Error))
  spy.mockRestore()
})
