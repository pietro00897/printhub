import { beforeEach, expect, test } from 'vitest'
import { PrintHubDB } from '../db/db'
import { repos } from '../db/repo'
import { loadId, marcar, remover } from './loads'

let db: PrintHubDB
beforeEach(() => {
  db = new PrintHubDB(`test-${crypto.randomUUID()}`)
})
const all = async () => (await repos(db).printerLoads.list()).map((l) => `${l.printerId}:${l.tool}:${l.spoolId}`).sort()

test('marca com id determinístico, dirty e sem evento de rolo', async () => {
  const res = await marcar('p1', 0, 's1', db)
  expect(res.movedFrom).toBeNull()
  expect(await all()).toEqual(['p1:0:s1'])
  expect((await repos(db).printerLoads.get(loadId('p1', 0)))?.id).toBe('load:p1:0')
  expect(await db.printerLoads.where('dirty').equals(1).count()).toBe(1)
  expect(await db.spoolEvents.count()).toBe(0)
})

test('trocar o rolo do slot substitui o registro', async () => {
  await marcar('p1', 1, 's1', db)
  await marcar('p1', 1, 's2', db)
  expect(await all()).toEqual(['p1:1:s2'])
})

test('rolo já em outro slot da mesma impressora sai de lá', async () => {
  await marcar('p1', 0, 's1', db)
  const res = await marcar('p1', 2, 's1', db)
  expect(res.movedFrom).toEqual({ printerId: 'p1', tool: 0 })
  expect(await all()).toEqual(['p1:2:s1'])
})

test('rolo em outra impressora sai de lá; marcar o mesmo rolo no mesmo slot não move', async () => {
  await marcar('p1', 0, 's1', db)
  const res = await marcar('p2', 0, 's1', db)
  expect(res.movedFrom).toEqual({ printerId: 'p1', tool: 0 })
  expect(await all()).toEqual(['p2:0:s1'])
  expect((await marcar('p2', 0, 's1', db)).movedFrom).toBeNull()
  expect(await all()).toEqual(['p2:0:s1'])
})

test('remover apaga o vínculo (sincroniza como deleted) e pode marcar de novo', async () => {
  await marcar('p1', 0, 's1', db)
  await remover('p1', 0, db)
  expect(await all()).toEqual([])
  expect((await db.printerLoads.get('load:p1:0'))?.deleted).toBe(true)
  await marcar('p1', 0, 's3', db)
  expect(await all()).toEqual(['p1:0:s3'])
})
