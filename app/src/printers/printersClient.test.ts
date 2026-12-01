import { beforeEach, expect, test, vi } from 'vitest'
import type { Agent } from '../domain/types'

const h = vi.hoisted(() => {
  const chain: Record<string, ReturnType<typeof vi.fn>> = {}
  let result: { data?: unknown; error?: { message: string } | null } = { data: [], error: null }
  for (const m of ['select', 'order', 'limit', 'eq', 'update', 'or']) chain[m] = vi.fn(() => ({ ...chain, then: (r: never, j: never) => Promise.resolve(result).then(r, j) }))
  const channelObj = { on: vi.fn(), subscribe: vi.fn() }
  channelObj.on.mockReturnValue(channelObj)
  channelObj.subscribe.mockReturnValue(channelObj)
  return {
    chain,
    channelObj,
    from: vi.fn(() => chain),
    channel: vi.fn(() => channelObj),
    removeChannel: vi.fn(),
    createSignedUrl: vi.fn(),
    insertJob: vi.fn(),
    setResult: (r: typeof result) => { result = r },
  }
})
vi.mock('../cloud/supabase', () => ({
  supabase: {
    from: h.from,
    channel: h.channel,
    removeChannel: h.removeChannel,
    storage: { from: vi.fn(() => ({ createSignedUrl: h.createSignedUrl })) },
  },
}))
vi.mock('../agents/jobsClient', () => ({ insertJob: h.insertJob }))

import { agentPrinter, clearSnapshotCache, listHistory, listPendingDeductions, markDeducted, watchHistory, listStatus, printerCapabilities, sendCommand, snapshotUrl, watchStatus } from './printersClient'

const statusRow = {
  printer_id: 'p1', agent_id: 'a1', state: 'printing', progress: 0.5, file_name: 'x.gcode', elapsed_s: 10, remaining_s: 20,
  nozzle: 210, nozzle_target: 215, bed: 60, bed_target: 60, light: null, message: null, snapshot_path: 'u/p1/latest.jpg', updated_at: 't',
}

beforeEach(() => {
  vi.clearAllMocks()
  clearSnapshotCache()
  h.channelObj.on.mockReturnValue(h.channelObj)
  h.channelObj.subscribe.mockReturnValue(h.channelObj)
  h.setResult({ data: [], error: null })
})

test('listStatus converte para camelCase', async () => {
  h.setResult({ data: [statusRow], error: null })
  const [s] = await listStatus()
  expect(h.from).toHaveBeenCalledWith('printer_status')
  expect(s).toMatchObject({ printerId: 'p1', agentId: 'a1', state: 'printing', nozzleTarget: 215, snapshotPath: 'u/p1/latest.jpg', light: null })
})

test('listStatus propaga erro', async () => {
  h.setResult({ data: null, error: { message: 'negado' } })
  await expect(listStatus()).rejects.toThrow('negado')
})

test('watchStatus assina a tabela, entrega linhas convertidas e cancela', () => {
  const cb = vi.fn()
  const stop = watchStatus(cb)
  expect(h.channelObj.on).toHaveBeenCalledWith('postgres_changes', expect.objectContaining({ table: 'printer_status', event: '*' }), expect.any(Function))
  const handler = h.channelObj.on.mock.calls[0][2] as (p: unknown) => void
  handler({ new: statusRow })
  handler({ new: {} })
  expect(cb).toHaveBeenCalledTimes(1)
  expect(cb.mock.calls[0][0]).toMatchObject({ printerId: 'p1', progress: 0.5 })
  stop()
  expect(h.removeChannel).toHaveBeenCalledWith(h.channelObj)
})

test('cada assinatura usa um nome de canal próprio (watchStatus e watchHistory)', () => {
  h.channel.mockClear()
  const a = watchStatus(vi.fn())
  const b = watchStatus(vi.fn())
  const c = watchHistory(vi.fn())
  const names = (h.channel.mock.calls as unknown as string[][]).map((call) => call[0])
  expect(new Set(names).size).toBe(3)
  expect(names[0]).toMatch(/^printer-status-\d+$/)
  a(); b(); c()
})

test('listHistory filtra pela impressora, ordena e limita', async () => {
  h.setResult({
    data: [{ id: 'h1', printer_id: 'p1', file_name: 'a.gcode', started_at: 's', finished_at: 'f', result: 'completed', grams: [{ tool: 0, grams: 12 }], project_id: null, part_id: null, deducted: false }],
    error: null,
  })
  const [row] = await listHistory('p1', 20)
  expect(h.chain.eq).toHaveBeenCalledWith('printer_id', 'p1')
  expect(h.chain.order).toHaveBeenCalledWith('finished_at', { ascending: false })
  expect(h.chain.limit).toHaveBeenCalledWith(20)
  expect(row).toMatchObject({ fileName: 'a.gcode', grams: [{ tool: 0, grams: 12 }], deducted: false })
})

test('snapshotUrl assina por 5 min e reaproveita até expirar', async () => {
  h.createSignedUrl.mockResolvedValue({ data: { signedUrl: 'https://x/1' }, error: null })
  expect(await snapshotUrl('a/b.jpg', 1000)).toBe('https://x/1')
  expect(h.createSignedUrl).toHaveBeenCalledWith('a/b.jpg', 300)
  expect(await snapshotUrl('a/b.jpg', 200_000)).toBe('https://x/1')
  expect(h.createSignedUrl).toHaveBeenCalledTimes(1)
  h.createSignedUrl.mockResolvedValue({ data: { signedUrl: 'https://x/2' }, error: null })
  expect(await snapshotUrl('a/b.jpg', 1000 + 300_000)).toBe('https://x/2')
  expect(await snapshotUrl('other.jpg', 1000)).toBe('https://x/2')
  expect(h.createSignedUrl).toHaveBeenCalledTimes(3)
})

test('snapshotUrl propaga erro', async () => {
  h.createSignedUrl.mockResolvedValue({ data: null, error: { message: 'nope' } })
  await expect(snapshotUrl('z.jpg')).rejects.toThrow('nope')
})

test('sendCommand cria o job printer com requires e printerId', async () => {
  h.insertJob.mockResolvedValue({ id: 'j1' })
  expect(await sendCommand('p1', { action: 'temp', target: 'bed', value: 60 })).toBe('j1')
  expect(h.insertJob).toHaveBeenCalledWith({ kind: 'printer', requires: 'printer:p1', payload: { action: 'temp', target: 'bed', value: 60, printerId: 'p1' } })
})

test('printerCapabilities lê agents.printers', () => {
  const a = { id: 'a', paused: false, printers: [{ printerId: 'p1', driver: 'moonraker', capabilities: ['pause', 'temp'], cameraStreamUrl: null }] } as unknown as Agent
  expect(agentPrinter([a], 'p1')?.driver).toBe('moonraker')
  expect(printerCapabilities([a], 'p1')).toEqual(['pause', 'temp'])
  expect(printerCapabilities([a], 'p2')).toEqual([])
})

test('listPendingDeductions filtra deducted=false e result=completed', async () => {
  h.setResult({ data: [{ id: 'h1', printer_id: 'p1', file_name: 'x.gcode', started_at: 'a', finished_at: 'b', result: 'completed', grams: [{ tool: 0, grams: 12 }], project_id: null, part_id: 'pt', deducted: false }], error: null })
  const rows = await listPendingDeductions()
  expect(h.from).toHaveBeenCalledWith('print_history')
  expect(h.chain.eq).toHaveBeenCalledWith('deducted', false)
  expect(h.chain.or).toHaveBeenCalledWith('result.eq.completed,progress.not.is.null')
  expect(h.chain.eq).not.toHaveBeenCalledWith('result', 'completed')
  expect(rows).toEqual([{ id: 'h1', printerId: 'p1', fileName: 'x.gcode', startedAt: 'a', finishedAt: 'b', result: 'completed', grams: [{ tool: 0, grams: 12 }], projectId: null, partId: 'pt', deducted: false, progress: null, externalId: null }])
})

test('markDeducted atualiza a linha; erro propaga', async () => {
  h.setResult({ data: null, error: null })
  await markDeducted('h1')
  expect(h.chain.update).toHaveBeenCalledWith({ deducted: true })
  expect(h.chain.eq).toHaveBeenCalledWith('id', 'h1')
  h.setResult({ data: null, error: { message: 'rls' } })
  await expect(markDeducted('h1')).rejects.toThrow('rls')
})

test('watchHistory assina a tabela e cancela', () => {
  const cb = vi.fn()
  const off = watchHistory(cb)
  expect(h.channelObj.on).toHaveBeenCalledWith('postgres_changes', expect.objectContaining({ table: 'print_history' }), expect.any(Function))
  const handler = h.channelObj.on.mock.calls.at(-1)![2] as () => void
  handler()
  expect(cb).toHaveBeenCalledTimes(1)
  off()
  expect(h.removeChannel).toHaveBeenCalled()
})

test('listPendingDeductions mapeia progress e external_id de cancelada', async () => {
  h.setResult({ data: [{ id: 'h2', printer_id: 'p1', file_name: 'x.gcode', started_at: 'a', finished_at: 'b', result: 'cancelled', grams: null, project_id: null, part_id: null, deducted: false, progress: 0.43, external_id: 'job9' }], error: null })
  const [r] = await listPendingDeductions()
  expect(r).toMatchObject({ result: 'cancelled', progress: 0.43, externalId: 'job9' })
})
