import { beforeEach, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => {
  const calls: { method: string; args: unknown[] }[] = []
  let result: { data?: unknown; error?: { message: string } | null } = { data: [], error: null }
  const chain: Record<string, unknown> = {}
  for (const m of ['select', 'order', 'limit', 'eq', 'update', 'gte']) {
    chain[m] = vi.fn((...args: unknown[]) => { calls.push({ method: m, args }); return { ...chain, then: (r: never, j: never) => Promise.resolve(result).then(r, j) } })
  }
  const channelObj = { on: vi.fn(), subscribe: vi.fn() }
  channelObj.on.mockReturnValue(channelObj)
  channelObj.subscribe.mockReturnValue(channelObj)
  return { calls, chain, channelObj, from: vi.fn(() => chain), channel: vi.fn(() => channelObj), removeChannel: vi.fn(), sendCommand: vi.fn(), setResult: (r: typeof result) => { result = r } }
})
vi.mock('../cloud/supabase', () => ({ supabase: { from: h.from, channel: h.channel, removeChannel: h.removeChannel } }))
vi.mock('./printersClient', () => ({ sendCommand: h.sendCommand }))

import { ignoreAlert, listAlerts, listOpenAlerts, pauseFromAlert, watchAlerts } from './aiClient'

const row = { id: 'a1', printer_id: 'p1', created_at: 't', score: 0.7, snapshot_path: 'u/p1/a1.jpg', status: 'open', resolved_at: null, resolved_by: null }
const alert = { id: 'a1', printerId: 'p1', createdAt: 't', score: 0.7, snapshotPath: null, status: 'open' as const, resolvedAt: null, resolvedBy: null }

beforeEach(() => {
  vi.clearAllMocks()
  h.calls.length = 0
  h.channelObj.on.mockReturnValue(h.channelObj)
  h.channelObj.subscribe.mockReturnValue(h.channelObj)
  h.sendCommand.mockResolvedValue('job1')
  h.setResult({ data: [], error: null })
})

test('listAlerts converte, filtra por impressora e limita', async () => {
  h.setResult({ data: [row], error: null })
  const [a] = await listAlerts('p1', 20)
  expect(h.from).toHaveBeenCalledWith('ai_alerts')
  expect(a).toEqual({ id: 'a1', printerId: 'p1', createdAt: 't', score: 0.7, snapshotPath: 'u/p1/a1.jpg', status: 'open', resolvedAt: null, resolvedBy: null })
  expect(h.calls.map((c) => c.method)).toEqual(['select', 'eq', 'order', 'limit'])
  expect(h.calls.find((c) => c.method === 'limit')?.args).toEqual([20])
})

test('listOpenAlerts filtra status open; erros propagam', async () => {
  await listOpenAlerts()
  expect(h.calls.find((c) => c.method === 'eq')?.args).toEqual(['status', 'open'])
  const gte = h.calls.find((c) => c.method === 'gte')?.args as [string, string]
  expect(gte[0]).toBe('created_at')
  expect(Date.now() - Date.parse(gte[1])).toBeGreaterThan(2 * 3600_000 - 5000)
  expect(Date.now() - Date.parse(gte[1])).toBeLessThan(2 * 3600_000 + 5000)
  h.setResult({ data: null, error: { message: 'negado' } })
  await expect(listOpenAlerts()).rejects.toThrow('negado')
})

test('watchAlerts usa canais com nomes únicos e cancela', () => {
  const off1 = watchAlerts(vi.fn())
  watchAlerts(vi.fn())
  const names = h.channel.mock.calls.map((c) => (c as unknown as string[])[0])
  expect(names[0]).not.toBe(names[1])
  off1()
  expect(h.removeChannel).toHaveBeenCalledTimes(1)
})

test('ignoreAlert atualiza só se estiver open', async () => {
  await ignoreAlert('a1')
  const upd = h.calls.find((c) => c.method === 'update')!.args[0] as Record<string, unknown>
  expect(upd).toMatchObject({ status: 'ignored', resolved_by: 'app' })
  expect(typeof upd.resolved_at).toBe('string')
  expect(h.calls.filter((c) => c.method === 'eq').map((c) => c.args)).toEqual([['id', 'a1'], ['status', 'open']])
})

test('pauseFromAlert envia pause com fileName e depois marca paused', async () => {
  await pauseFromAlert(alert, 'peça.gcode')
  expect(h.sendCommand).toHaveBeenCalledWith('p1', { action: 'pause', fileName: 'peça.gcode' })
  expect(h.calls.find((c) => c.method === 'update')!.args[0]).toMatchObject({ status: 'paused', resolved_by: 'app' })
})

test('pauseFromAlert sem fileName; se o comando falha, não mexe no alerta', async () => {
  await pauseFromAlert(alert)
  expect(h.sendCommand).toHaveBeenCalledWith('p1', { action: 'pause' })
  h.calls.length = 0
  h.sendCommand.mockRejectedValueOnce(new Error('falhou'))
  await expect(pauseFromAlert(alert, 'x')).rejects.toThrow('falhou')
  expect(h.calls.some((c) => c.method === 'update')).toBe(false)
})
