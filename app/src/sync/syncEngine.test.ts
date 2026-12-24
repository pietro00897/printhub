import { beforeEach, expect, test } from 'vitest'
import { PrintHubDB } from '../db/db'
import { repos } from '../db/repo'
import type { Filament, Project, SpoolEvent } from '../domain/types'
import { newProject } from '../project/record'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import { spoolRemaining } from '../stock/stock'
import { createSpools, deductForPart } from '../stock/stockService'
import { syncOnce } from './syncEngine'
import type { PushItem, RemoteRecord, RemoteStore } from './types'
import { TEST_PRINTERS } from '../test/fixtures'

// Imita o comportamento de push_records + select por synced_at.
class FakeRemote implements RemoteStore {
  rows = new Map<string, RemoteRecord>()
  private clock = 0
  async push(items: PushItem[]) {
    for (const i of items) {
      const key = `${i.kind}/${i.id}`
      const existing = this.rows.get(key)
      if (!existing || Date.parse(existing.updated_at) < Date.parse(i.updated_at)) {
        this.rows.set(key, { ...i, synced_at: new Date(Date.UTC(2026, 0, 1) + ++this.clock).toISOString() })
      }
    }
  }
  async pullSince(cursor: string | null, limit: number) {
    return [...this.rows.values()]
      .filter((r) => !cursor || Date.parse(r.synced_at) > Date.parse(cursor))
      .sort((a, b) => Date.parse(a.synced_at) - Date.parse(b.synced_at))
      .slice(0, limit)
  }
}

const fil = (id: string, updatedAt: string, brand = 'Voolt'): Filament & { dirty: 0 | 1 } => ({
  id, brand, type: 'PLA', colorName: 'Azul', colorHex: '#0000FF', pricePaidCents: 12000,
  spoolWeightG: 1000, archived: false, updatedAt, deleted: false, dirty: 1,
})

let a: PrintHubDB, b: PrintHubDB, remote: FakeRemote
beforeEach(() => {
  a = new PrintHubDB(`a-${crypto.randomUUID()}`)
  b = new PrintHubDB(`b-${crypto.randomUUID()}`)
  remote = new FakeRemote()
})

test('envia registros sujos e limpa a flag', async () => {
  await repos(a).filaments.save(fil('f1', ''))
  const r = await syncOnce(a, remote)
  expect(r.pushed).toBe(1)
  expect((await a.filaments.get('f1'))?.dirty).toBe(0)
  expect(remote.rows.has('filaments/f1')).toBe(true)
})

test('outro aparelho recebe o registro', async () => {
  await repos(a).filaments.save(fil('f1', ''))
  await syncOnce(a, remote)
  const r = await syncOnce(b, remote)
  expect(r.pulled).toBe(1)
  expect((await repos(b).filaments.get('f1'))?.brand).toBe('Voolt')
})

test('remoto mais novo vence edição local mais antiga', async () => {
  await remote.push([{ kind: 'filaments', id: 'f1', data: fil('f1', '2026-02-01T00:00:00.000Z', 'Remoto'), updated_at: '2026-02-01T00:00:00.000Z', deleted: false }])
  await a.filaments.put(fil('f1', '2026-01-01T00:00:00.000Z', 'Local'))
  await syncOnce(a, remote)
  const local = await a.filaments.get('f1')
  expect(local?.brand).toBe('Remoto')
  expect(local?.dirty).toBe(0)
})

test('local mais novo vence remoto mais antigo', async () => {
  await remote.push([{ kind: 'filaments', id: 'f1', data: fil('f1', '2026-01-01T00:00:00.000Z', 'Remoto'), updated_at: '2026-01-01T00:00:00.000Z', deleted: false }])
  await a.filaments.put(fil('f1', '2026-03-01T00:00:00.000Z', 'Local'))
  await syncOnce(a, remote)
  expect((await a.filaments.get('f1'))?.brand).toBe('Local')
  expect((remote.rows.get('filaments/f1')?.data as Filament | undefined)?.brand).toBe('Local')
})

test('exclusão se propaga', async () => {
  await repos(a).filaments.save(fil('f1', ''))
  await syncOnce(a, remote)
  await syncOnce(b, remote)
  await repos(a).filaments.remove('f1')
  await syncOnce(a, remote)
  await syncOnce(b, remote)
  expect(await repos(b).filaments.list()).toEqual([])
})

test('paginação traz tudo e guarda o cursor', async () => {
  for (const id of ['f1', 'f2', 'f3']) await repos(a).filaments.save(fil(id, ''))
  await syncOnce(a, remote)
  const r = await syncOnce(b, remote, 2)
  expect(r.pulled).toBe(3)
  expect((await b.meta.get('lastSyncedAt'))?.value).toBeTruthy()
  expect((await syncOnce(b, remote, 2)).pulled).toBe(0)
})

test('formato real do Postgres: normaliza updatedAt e guarda cursor cru', async () => {
  const rawUpdated = '2026-02-01T00:00:00.123456+00:00'
  const rawSynced = '2026-02-01T00:00:01.654321+00:00'
  remote.rows.set('filaments/f1', {
    kind: 'filaments', id: 'f1', data: fil('f1', rawUpdated, 'Remoto'),
    updated_at: rawUpdated, deleted: false, synced_at: rawSynced,
  })
  await a.filaments.put(fil('f1', '2026-01-01T00:00:00.000Z', 'Local'))
  const r = await syncOnce(a, remote)
  expect(r.pulled).toBe(1)
  const local = await a.filaments.get('f1')
  expect(local?.brand).toBe('Remoto')
  expect(local?.updatedAt).toBe('2026-02-01T00:00:00.123Z')
  expect((await a.meta.get('lastSyncedAt'))?.value).toBe(rawSynced)
  expect((await syncOnce(a, remote)).pulled).toBe(0)
})

test('projeto sujo é enviado como kind projects e arquivos locais não sobem', async () => {
  const project: Project = {
    id: 'p1', name: 'Suporte', customer: '', quoteId: null, status: 'approved', channelId: 'c1',
    laborHours: 0, packagingCents: 0, shippingCents: 0, overrides: {}, finalPriceCents: null,
    dueDate: null, notes: '', parts: [], files: [], snapshot: null,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '', deleted: false,
  }
  await repos(a).projects.save(project)
  await a.localFiles.put({ id: 'lf1', projectId: 'p1', mime: 'model/stl', data: new Uint8Array([1]).buffer, createdAt: '2026-01-01T00:00:00.000Z' })
  const r = await syncOnce(a, remote)
  expect(r.pushed).toBe(1)
  expect([...remote.rows.keys()]).toEqual(['projects/p1'])
  expect(await syncOnce(b, remote)).toEqual({ pushed: 0, pulled: 1 })
  expect((await repos(b).projects.get('p1'))?.name).toBe('Suporte')
  expect(await b.localFiles.count()).toBe(0)
})

test('dois aparelhos consumindo offline do mesmo rolo: o restante soma os dois consumos', async () => {
  const spool = {
    id: 's1', filamentId: 'f1', locationId: 'l1', code: 'R-001', initialNetG: 1000, tareG: 200, status: 'active' as const,
    tagUid: null, notes: '', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '', deleted: false,
  }
  const evt = (id: string, kind: SpoolEvent['kind'], at: string, extra: Partial<SpoolEvent>): SpoolEvent => ({
    id, spoolId: 's1', kind, at, netG: null, deltaG: null, fromLocationId: null, toLocationId: null,
    projectId: null, partId: null, note: '', updatedAt: '', deleted: false, ...extra,
  })
  await repos(a).spools.save(spool)
  await repos(a).spoolEvents.save(evt('e-create', 'create', '2026-01-01T00:00:00.000Z', { netG: 1000 }))
  await syncOnce(a, remote)
  await syncOnce(b, remote)
  // offline: cada aparelho consome o seu
  await repos(a).spoolEvents.save(evt('e-a', 'consume', '2026-01-02T00:00:00.000Z', { deltaG: 120 }))
  await repos(b).spoolEvents.save(evt('e-b', 'consume', '2026-01-02T01:00:00.000Z', { deltaG: 80 }))
  await syncOnce(a, remote)
  await syncOnce(b, remote)
  await syncOnce(a, remote)
  expect(spoolRemaining(await repos(a).spoolEvents.list())).toBe(800)
  expect(spoolRemaining(await repos(b).spoolEvents.list())).toBe(800)
})

test('dois aparelhos descontando a mesma peça: o restante reflete um desconto só', async () => {
  const proj = newProject({ printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS })
  const project = { ...proj, id: 'p1', parts: [{ ...proj.parts[0], id: 'part1', status: 'printed' as const }] }
  await repos(a).projects.save(project)
  const [spool] = await createSpools({ filamentId: 'f1', locationId: 'l1', initialNetG: 1000, tareG: 200 }, new Date('2026-01-01T00:00:00Z'), a)
  await syncOnce(a, remote)
  await syncOnce(b, remote)
  const allocs = [{ filamentId: 'f1', grams: 100, spoolId: spool.id, index: 0 }]
  await deductForPart('p1', 'part1', allocs, new Date('2026-01-02T00:00:00Z'), a)
  await deductForPart('p1', 'part1', allocs, new Date('2026-01-02T01:00:00Z'), b)
  await syncOnce(a, remote)
  await syncOnce(b, remote)
  await syncOnce(a, remote)
  for (const d of [a, b]) {
    const events = (await repos(d).spoolEvents.list()).filter((e) => e.kind === 'consume')
    expect(events).toHaveLength(1)
    expect(spoolRemaining(await repos(d).spoolEvents.list())).toBe(900)
  }
})
