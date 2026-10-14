import { beforeEach, expect, test } from 'vitest'
import { PrintHubDB } from '../db/db'
import { repos } from '../db/repo'
import { spoolRemaining } from './stock'
import {
  adjustSpool, consumeSpool, createSpools, deductForPart, moveSpool, partDeductions, revertPart, setSpoolStatus, weighSpool,
} from './stockService'

let db: PrintHubDB
beforeEach(() => {
  db = new PrintHubDB(`test-${crypto.randomUUID()}`)
})

const T = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, n))
const base = { filamentId: 'f1', locationId: 'l1', initialNetG: 1000, tareG: 200 }
const remaining = async (id: string) => spoolRemaining((await repos(db).spoolEvents.list()).filter((e) => e.spoolId === id))

test('cria N rolos com códigos sequenciais e evento create', async () => {
  const spools = await createSpools({ ...base, quantity: 3 }, T(0), db)
  expect(spools.map((s) => s.code)).toEqual(['R-001', 'R-002', 'R-003'])
  expect(spools.every((s) => s.status === 'active' && s.tagUid === null)).toBe(true)
  const events = await repos(db).spoolEvents.list()
  expect(events).toHaveLength(3)
  expect(events.every((e) => e.kind === 'create' && e.netG === 1000)).toBe(true)
  expect(await db.spools.where('dirty').equals(1).count()).toBe(3)
  const more = await createSpools(base, T(1), db)
  expect(more[0].code).toBe('R-004')
})

test('pesar usa bruto − tara e atualiza a tara quando muda', async () => {
  const [s] = await createSpools(base, T(0), db)
  const e = await weighSpool(s.id, 900, { now: T(1) }, db)
  expect(e.kind).toBe('weigh')
  expect(e.netG).toBe(700)
  const e2 = await weighSpool(s.id, 900, { tareG: 250, now: T(5) }, db)
  expect(e2.netG).toBe(650)
  expect((await repos(db).spools.get(s.id))?.tareG).toBe(250)
  expect(await remaining(s.id)).toBe(650)
})

test('consumir e ajustar', async () => {
  const [s] = await createSpools(base, T(0), db)
  await consumeSpool(s.id, 100, { note: 'teste', now: T(1) }, db)
  await consumeSpool(s.id, 50.5, { now: T(2) }, db)
  expect(await remaining(s.id)).toBe(849.5)
  await adjustSpool(s.id, 500, 'conferido', T(3), db)
  expect(await remaining(s.id)).toBe(500)
})

test('mover atualiza o local e grava o histórico; mesmo local não cria evento', async () => {
  const [s] = await createSpools(base, T(0), db)
  const e = await moveSpool(s.id, 'l2', T(1), db)
  expect(e).toMatchObject({ kind: 'move', fromLocationId: 'l1', toLocationId: 'l2' })
  expect((await repos(db).spools.get(s.id))?.locationId).toBe('l2')
  const before = (await repos(db).spoolEvents.list()).length
  expect(await moveSpool(s.id, 'l2', T(2), db)).toBeNull()
  expect((await repos(db).spoolEvents.list()).length).toBe(before)
})

test('setSpoolStatus', async () => {
  const [s] = await createSpools(base, T(0), db)
  await setSpoolStatus(s.id, 'empty', db)
  expect((await repos(db).spools.get(s.id))?.status).toBe('empty')
})

test('desconto da peça e estorno restauram o restante', async () => {
  const [s1, s2] = await createSpools({ ...base, quantity: 2 }, T(0), db)
  const events = await deductForPart(
    'p1', 'part1',
    [
      { filamentId: 'f1', grams: 120, spoolId: s1.id },
      { filamentId: 'f1', grams: 30, spoolId: s2.id },
      { filamentId: 'f2', grams: 40, spoolId: null },
      { filamentId: 'f1', grams: 0, spoolId: s1.id },
    ],
    T(1), db,
  )
  expect(events).toHaveLength(2)
  expect(events.every((e) => e.projectId === 'p1' && e.partId === 'part1')).toBe(true)
  expect(await remaining(s1.id)).toBe(880)
  expect(await remaining(s2.id)).toBe(970)
  expect(await partDeductions('p1', 'part1', db)).toHaveLength(2)
  expect(await partDeductions('p1', 'outra', db)).toHaveLength(0)
  expect(await revertPart('p1', 'part1', db)).toBe(2)
  expect(await remaining(s1.id)).toBe(1000)
  expect(await remaining(s2.id)).toBe(1000)
  expect(await partDeductions('p1', 'part1', db)).toHaveLength(0)
  expect(await revertPart('p1', 'part1', db)).toBe(0)
})
