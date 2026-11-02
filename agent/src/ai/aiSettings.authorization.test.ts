import { afterEach, expect, it, vi } from 'vitest'
import { createAiSettings } from './aiSettings'

afterEach(() => vi.useRealTimers())
const log = () => ({ info: vi.fn(), warn: vi.fn() })

it.each([undefined, {}, { autoPauseMin: 5 }, { enabled: true }, { enabled: true, autoPauseMin: -1 }])(
  'T07: política incompleta ou inválida %j não concede permissão', async (ai) => {
    const s = createAiSettings({ cloud: { fetchRecords: async (kind) => kind === 'printers' ? [{ id: 'p', data: { ai } }] : [] }, log: log() })
    await s.refresh()
    expect(s.known()).toBe(true)
    expect(s.pauseAuthorization('p')).toBeNull()
  },
)

it('T05/T09: preserva opção explícita existente; revogação e recuperação ganham outra revisão', async () => {
  let offline = false
  const s = createAiSettings({ cloud: { fetchRecords: async (kind) => {
    if (offline) throw new Error('offline')
    return kind === 'printers' ? [{ id: 'p', data: { ai: { enabled: true, autoPauseMin: 5 } } }] : []
  } }, log: log() })
  await s.refresh()
  const first = s.pauseAuthorization('p')
  expect(first).not.toBeNull()
  await s.refresh()
  expect(s.pauseAuthorization('p')).toBe(first)
  offline = true
  expect(await s.refresh()).toBe(false)
  expect(s.pauseAuthorization('p')).toBeNull()
  expect(s.printer('p').autoPauseMin).toBe(5)
  offline = false
  await s.refresh()
  expect(s.pauseAuthorization('p')).not.toBe(first)
})

it('T08: resposta antiga não restaura permissão após revogação mais recente', async () => {
  let release!: (rows: Array<{ id: string; data: unknown }>) => void
  const fetchRecords = vi.fn(async (_kind: string): Promise<Array<{ id: string; data: unknown }>> => [])
  const s = createAiSettings({ cloud: { fetchRecords }, log: log() })
  fetchRecords.mockImplementationOnce(() => new Promise((r) => { release = r }))
  const old = s.refresh()
  fetchRecords.mockImplementation(async (kind) => kind === 'printers' ? [{ id: 'p', data: { ai: { enabled: true, autoPauseMin: 0 } } }] : [])
  expect(await s.refresh()).toBe(true)
  release([{ id: 'p', data: { ai: { enabled: true, autoPauseMin: 5 } } }])
  await old
  expect(s.printer('p').autoPauseMin).toBe(0)
  expect(s.pauseAuthorization('p')).toBeNull()
})

it('T07/T09: reinício offline mantém monitoramento do disco, sem autoridade para pausar', async () => {
  vi.useFakeTimers()
  const s = createAiSettings({
    cloud: { fetchRecords: async () => { throw new Error('offline') } }, log: log(),
    store: { read: () => JSON.stringify({ printers: { p: { name: 'P', enabled: true, sensitivity: 'media', autoPauseMin: 5 } } }), write: vi.fn() },
  })
  s.start(); await vi.advanceTimersByTimeAsync(0)
  expect(s.known()).toBe(true)
  expect(s.printer('p').enabled).toBe(true)
  expect(s.printer('p').autoPauseMin).toBe(5)
  expect(s.pauseAuthorization('p')).toBeNull()
  s.stop()
})

it('T09: stop invalida consulta em voo sem restaurar autorização no retorno', async () => {
  let release!: (rows: Array<{ id: string; data: unknown }>) => void
  const s = createAiSettings({ cloud: { fetchRecords: (kind) => kind === 'printers' ? new Promise((r) => { release = r }) : Promise.resolve([]) }, log: log() })
  const pending = s.refresh()
  s.stop()
  release([{ id: 'p', data: { ai: { enabled: true, autoPauseMin: 5 } } }])
  expect(await pending).toBe(false)
  expect(s.pauseAuthorization('p')).toBeNull()
})

it('T05/T08: consultas de duas impressoras não revogam permissões válidas entre si', async () => {
  const releases: Array<(rows: Array<{ id: string; data: unknown }>) => void> = []
  const rows = ['p1', 'p2'].map((id) => ({ id, data: { ai: { enabled: true, autoPauseMin: 5 } } }))
  const s = createAiSettings({ cloud: { fetchRecords: (kind) => kind === 'printers' ? new Promise((r) => releases.push(r)) : Promise.resolve([]) }, log: log() })
  const first = s.refresh(), second = s.refresh()
  releases[0](rows); releases[1](rows)
  expect(await Promise.all([first, second])).toEqual([true, true])
  expect(s.pauseAuthorization('p1')).not.toBeNull()
  expect(s.pauseAuthorization('p2')).not.toBeNull()
})
