import { act, render, screen, waitFor } from '@testing-library/react'
import { useEffect } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import type { RemoteStore } from '../sync/types'
import { SyncProvider } from './SyncProvider'
import { SYNC_LABELS, useSync } from './syncContext'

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
  useEffect(() => {
    request = requestSync
  }, [requestSync])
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

test('offline mostra o status Offline e não chama o remoto', async () => {
  const spy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  render(<SyncProvider remote={remote}><Probe /></SyncProvider>)
  expect(screen.getByRole('status')).toHaveTextContent('Offline')
  await act(async () => { await request() })
  expect(state.calls).toBe(0)
  spy.mockRestore()
})

test('depois do sync limpa blobs órfãos', async () => {
  const { db } = await import('../db/db')
  await db.localFiles.put({ id: 'orfao', projectId: 'p', mime: 'x', data: new ArrayBuffer(1), createdAt: '' })
  render(<SyncProvider remote={remote}><Probe /></SyncProvider>)
  await act(async () => { state.releases[0]() })
  await waitFor(async () => expect(await db.localFiles.get('orfao')).toBeUndefined())
})

test('registro pendente gravado em qualquer tela dispara o sync sem esperar o intervalo', async () => {
  const { db } = await import('../db/db')
  render(<SyncProvider remote={remote} pushDelayMs={0}><Probe /></SyncProvider>)
  await act(async () => { state.releases[0]() })
  expect(state.calls).toBe(1)
  await act(async () => {
    await db.locations.put({ id: 'loc-pendente', name: 'Casa C', order: 9, archived: false, updatedAt: '2026-10-20T00:00:00.000Z', deleted: false, dirty: 1 })
  })
  await waitFor(() => expect(state.calls).toBe(2))
  await act(async () => { state.releases[1]() })
  await db.locations.delete('loc-pendente')
})

test('a primeira sincronização que dá certo deixa a marca para a configuração inicial', async () => {
  const { db } = await import('../db/db')
  const { FIRST_SYNC_KEY } = await import('./firstSync')
  await db.meta.delete(FIRST_SYNC_KEY)
  state.fail = true
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const { unmount } = render(<SyncProvider remote={remote}><Probe /></SyncProvider>)
  await act(async () => { state.releases[0]() })
  expect(await db.meta.get(FIRST_SYNC_KEY)).toBeUndefined()
  unmount()
  state.fail = false
  render(<SyncProvider remote={remote}><Probe /></SyncProvider>)
  await act(async () => { state.releases[1]() })
  await waitFor(async () => expect(await db.meta.get(FIRST_SYNC_KEY)).toBeDefined())
  vi.restoreAllMocks()
})
