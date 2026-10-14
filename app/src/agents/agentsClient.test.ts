import { beforeEach, expect, test, vi } from 'vitest'
import type { Agent } from '../domain/types'

const h = vi.hoisted(() => {
  const chain: Record<string, ReturnType<typeof vi.fn>> = {}
  let result: { data?: unknown; error?: { message: string } | null } = { data: [], error: null }
  const thenable = () => Promise.resolve(result)
  for (const m of ['select', 'order', 'update', 'delete', 'eq']) chain[m] = vi.fn(() => ({ ...chain, then: (r: never, j: never) => thenable().then(r, j) }))
  return { chain, from: vi.fn(() => chain), setResult: (r: typeof result) => { result = r } }
})
vi.mock('../cloud/supabase', () => ({ supabase: { from: h.from } }))

import { hasCapability, isOnline, listAgents, presetOptions, printerSlicer, removeAgent, setPaused } from './agentsClient'

const NOW = Date.parse('2026-10-14T12:00:00Z')
const agent = (patch: Partial<Agent> = {}): Agent => ({
  id: 'a1', name: 'PC', locationId: null, platform: 'win32', version: '1', capabilities: ['slice:orca'], presets: {},
  paused: false, lastSeen: new Date(NOW - 10_000).toISOString(), createdAt: '', ...patch,
})

beforeEach(() => {
  vi.clearAllMocks()
  h.setResult({ data: [], error: null })
})

test('listAgents converte as linhas para camelCase', async () => {
  h.setResult({ data: [{ id: 'a1', name: 'PC', location_id: 'l1', platform: 'win32', version: '1.0', capabilities: ['slice:orca'], presets: { orca: { machine: ['M'] } }, paused: true, last_seen: 'x', created_at: 'y' }], error: null })
  const [a] = await listAgents()
  expect(h.from).toHaveBeenCalledWith('agents')
  expect(a).toMatchObject({ id: 'a1', locationId: 'l1', paused: true, lastSeen: 'x', presets: { orca: { machine: ['M'] } } })
})

test('listAgents propaga erro', async () => {
  h.setResult({ data: null, error: { message: 'negado' } })
  await expect(listAgents()).rejects.toThrow('negado')
})

test('setPaused e removeAgent filtram pelo id', async () => {
  await setPaused('a1', true)
  expect(h.chain.update).toHaveBeenCalledWith({ paused: true })
  expect(h.chain.eq).toHaveBeenCalledWith('id', 'a1')
  await removeAgent('a2')
  expect(h.chain.delete).toHaveBeenCalled()
  expect(h.chain.eq).toHaveBeenCalledWith('id', 'a2')
})

test('isOnline considera 90 s', () => {
  expect(isOnline(agent(), NOW)).toBe(true)
  expect(isOnline(agent({ lastSeen: new Date(NOW - 91_000).toISOString() }), NOW)).toBe(false)
  expect(isOnline(agent({ lastSeen: null }), NOW)).toBe(false)
})

test('hasCapability exige capacidade, não pausado e visto em 24 h', () => {
  expect(hasCapability([agent()], 'slice:orca', NOW)).toBe(true)
  expect(hasCapability([agent()], 'slice:orca-flashforge', NOW)).toBe(false)
  expect(hasCapability([agent({ paused: true })], 'slice:orca', NOW)).toBe(false)
  const old = agent({ lastSeen: new Date(NOW - 25 * 3600_000).toISOString() })
  expect(hasCapability([old], 'slice:orca', NOW)).toBe(false)
  expect(hasCapability([old], 'slice:orca', NOW, 48 * 3600_000)).toBe(true)
})

test('printerSlicer usa o campo ou o padrão pelo nome', () => {
  expect(printerSlicer({ name: 'Flashforge AD5X' })).toBe('orca-flashforge')
  expect(printerSlicer({ name: 'Elegoo Neptune 4 Pro' })).toBe('orca')
  expect(printerSlicer({ name: 'Flashforge X', slicer: 'orca' })).toBe('orca')
})

test('presetOptions une os perfis dos agentes sem repetir', () => {
  const a = agent({ presets: { orca: { machine: ['B', 'A'] } } })
  const b = agent({ id: 'a2', presets: { orca: { machine: ['A', 'C'] }, 'orca-flashforge': { machine: ['Z'] } } })
  expect(presetOptions([a, b], 'orca', 'machine')).toEqual(['A', 'B', 'C'])
  expect(presetOptions([a, b], 'orca', 'process')).toEqual([])
})
