import { beforeEach, expect, test } from 'vitest'
import { PrintHubDB } from '../db/db'
import { repos } from '../db/repo'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { PartStatus } from '../domain/types'
import { newProject } from '../project/record'
import { spoolRemaining } from './stock'
import {
  adjustSpool, consumeSpool, createSpools, deductForPart, deleteSpool, moveSpool, partDeductions, revertPart, setInitialNetG,
  setSpoolStatus, swapLocationOrder, weighSpool,
} from './stockService'
import { TEST_PRINTERS } from '../test/fixtures'

let db: PrintHubDB
beforeEach(() => {
  db = new PrintHubDB(`test-${crypto.randomUUID()}`)
})

const T = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, n))
const base = { filamentId: 'f1', locationId: 'l1', initialNetG: 1000, tareG: 200 }
const ctx = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
async function seedProject(status: PartStatus = 'printed', target: PrintHubDB = db) {
  const p = newProject(ctx)
  const project = { ...p, id: 'p1', parts: [{ ...p.parts[0], id: 'part1', status }] }
  await repos(target).projects.save(project)
  return project
}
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
  await seedProject()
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

test('at nunca passa do relógio de quem grava', async () => {
  const [s] = await createSpools(base, new Date(Date.now() + 3 * 86400000), db)
  const e = await consumeSpool(s.id, 10, { now: new Date(Date.now() + 86400000) }, db)
  expect(Date.parse(e.at)).toBeLessThanOrEqual(Date.now())
  const events = await repos(db).spoolEvents.list()
  expect(events.every((x) => Date.parse(x.at) <= Date.now())).toBe(true)
})

test('desconto usa ids determinísticos pelo índice do material e regravar não duplica', async () => {
  await seedProject()
  const [s] = await createSpools(base, T(0), db)
  const allocs = [{ filamentId: 'f1', grams: 10, spoolId: s.id, index: 1 }, { filamentId: 'f2', grams: 5, spoolId: s.id, index: 2 }]
  const first = await deductForPart('p1', 'part1', allocs, T(1), db)
  expect(first.map((e) => e.id)).toEqual(['consume:p1:part1:1', 'consume:p1:part1:2'])
  await deductForPart('p1', 'part1', allocs, T(2), db)
  expect(await partDeductions('p1', 'part1', db)).toHaveLength(2)
  expect(await remaining(s.id)).toBe(985)
})

test('descontar de novo depois do estorno desfaz a exclusão', async () => {
  await seedProject()
  const [s] = await createSpools(base, T(0), db)
  const allocs = [{ filamentId: 'f1', grams: 100, spoolId: s.id, index: 0 }]
  await deductForPart('p1', 'part1', allocs, T(1), db)
  await revertPart('p1', 'part1', db)
  expect(await remaining(s.id)).toBe(1000)
  await deductForPart('p1', 'part1', allocs, T(2), db)
  expect(await remaining(s.id)).toBe(900)
  expect((await db.spoolEvents.get('consume:p1:part1:0'))?.deleted).toBe(false)
})

test('desconto aborta se a peça não está mais impressa no banco', async () => {
  await seedProject('todo')
  const [s] = await createSpools(base, T(0), db)
  const allocs = [{ filamentId: 'f1', grams: 100, spoolId: s.id, index: 0 }]
  expect(await deductForPart('p1', 'part1', allocs, T(1), db)).toEqual([])
  expect(await deductForPart('nada', 'part1', allocs, T(1), db)).toEqual([])
  expect(await remaining(s.id)).toBe(1000)
})

test('markPrinted: a peça vira impressa na mesma transação, só se algum consumo for gravado', async () => {
  await seedProject('todo')
  const [s] = await createSpools(base, T(0), db)
  const status = async () => (await repos(db).projects.get('p1'))!.parts[0].status
  expect(await deductForPart('p1', 'part1', [{ filamentId: 'f1', grams: 100, spoolId: null, index: 0 }], T(1), db, { markPrinted: true })).toEqual([])
  expect(await status()).toBe('todo')
  const out = await deductForPart('p1', 'part1', [{ filamentId: 'f1', grams: 100, spoolId: s.id, index: 0 }], T(2), db, { markPrinted: true })
  expect(out).toHaveLength(1)
  expect(await status()).toBe('printed')
})

test('idPrefix troca o prefixo do id do consumo (reimpressão por histórico)', async () => {
  await seedProject()
  const [s] = await createSpools(base, T(0), db)
  const allocs = [{ filamentId: 'f1', grams: 10, spoolId: s.id, index: 0 }]
  await deductForPart('p1', 'part1', allocs, T(1), db)
  const again = await deductForPart('p1', 'part1', allocs, T(2), db, { idPrefix: 'consume:history:h9' })
  expect(again.map((e) => e.id)).toEqual(['consume:history:h9:0'])
  expect(await remaining(s.id)).toBe(980)
})

test('excluir o rolo apaga também os eventos, numa só operação', async () => {
  const [s, other] = await createSpools({ ...base, quantity: 2 }, T(0), db)
  await consumeSpool(s.id, 10, { now: T(1) }, db)
  await deleteSpool(s.id, db)
  expect(await repos(db).spools.get(s.id)).toBeUndefined()
  expect((await repos(db).spoolEvents.list()).map((e) => e.spoolId)).toEqual([other.id])
  const raw = await db.spoolEvents.where('spoolId').equals(s.id).toArray()
  expect(raw).toHaveLength(2)
  expect(raw.every((e) => e.deleted && e.dirty === 1)).toBe(true)
})

test('peso inicial sem pesagem/ajuste também muda o evento de cadastro', async () => {
  const [s] = await createSpools(base, T(0), db)
  await consumeSpool(s.id, 100, { now: T(1) }, db)
  await setInitialNetG(s.id, 800, db)
  expect((await repos(db).spools.get(s.id))?.initialNetG).toBe(800)
  expect(await remaining(s.id)).toBe(700)
})

test('peso inicial com pesagem depois só muda o campo', async () => {
  const [s] = await createSpools(base, T(0), db)
  await weighSpool(s.id, 900, { now: T(1) }, db)
  await setInitialNetG(s.id, 800, db)
  expect((await repos(db).spools.get(s.id))?.initialNetG).toBe(800)
  expect(await remaining(s.id)).toBe(700)
  const create = (await repos(db).spoolEvents.list()).find((e) => e.kind === 'create')
  expect(create?.netG).toBe(1000)
})

test('trocar a ordem de dois locais grava as duas linhas juntas', async () => {
  const r = repos(db)
  await r.locations.save({ id: 'a', updatedAt: '', deleted: false, name: 'A', order: 0, archived: false })
  await r.locations.save({ id: 'b', updatedAt: '', deleted: false, name: 'B', order: 1, archived: false })
  await db.locations.where('dirty').equals(1).modify({ dirty: 0 })
  await swapLocationOrder('a', 'b', db)
  expect([(await r.locations.get('a'))?.order, (await r.locations.get('b'))?.order]).toEqual([1, 0])
  expect(await db.locations.where('dirty').equals(1).count()).toBe(2)
  await swapLocationOrder('a', 'nada', db)
  expect((await r.locations.get('a'))?.order).toBe(1)
})
