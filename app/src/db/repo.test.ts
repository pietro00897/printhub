import { beforeEach, expect, test } from 'vitest'
import type { Filament } from '../domain/types'
import { PrintHubDB } from './db'
import { repos } from './repo'

let db: PrintHubDB
beforeEach(() => {
  db = new PrintHubDB(`test-${crypto.randomUUID()}`)
})

const filament = (id: string): Filament => ({
  id, brand: 'Voolt', type: 'PLA', colorName: 'Azul', colorHex: '#0000FF',
  pricePaidCents: 12000, spoolWeightG: 1000, archived: false, updatedAt: '', deleted: false,
})

test('save marca dirty e atualiza updatedAt', async () => {
  const r = repos(db)
  const saved = await r.filaments.save(filament('f1'))
  expect(saved.updatedAt).not.toBe('')
  expect(saved).not.toHaveProperty('dirty')
  expect((await db.filaments.get('f1'))?.dirty).toBe(1)
})

test('list e get ignoram removidos', async () => {
  const r = repos(db)
  await r.filaments.save(filament('f1'))
  await r.filaments.save(filament('f2'))
  await r.filaments.remove('f1')
  expect((await r.filaments.list()).map((f) => f.id)).toEqual(['f2'])
  expect(await r.filaments.get('f1')).toBeUndefined()
  const raw = await db.filaments.get('f1')
  expect(raw?.deleted).toBe(true)
  expect(raw?.dirty).toBe(1)
})

test('update relê a linha, aplica fn e marca dirty', async () => {
  const r = repos(db)
  await r.filaments.save(filament('f1'))
  await db.filaments.update('f1', { dirty: 0 })
  // edição concorrente entre o save e o update não é perdida
  await db.filaments.update('f1', { brand: 'Outra' })
  const next = await r.filaments.update('f1', (f) => ({ ...f, colorName: 'Verde' }))
  expect(next).toMatchObject({ brand: 'Outra', colorName: 'Verde' })
  expect(next).not.toHaveProperty('dirty')
  expect((await db.filaments.get('f1'))?.dirty).toBe(1)
})

test('update não grava se fn devolve o mesmo objeto, nem em linha removida ou inexistente', async () => {
  const r = repos(db)
  await r.filaments.save(filament('f1'))
  await db.filaments.update('f1', { dirty: 0 })
  await r.filaments.update('f1', (f) => f)
  expect((await db.filaments.get('f1'))?.dirty).toBe(0)
  await r.filaments.remove('f1')
  expect(await r.filaments.update('f1', (f) => ({ ...f, brand: 'X' }))).toBeUndefined()
  expect(await r.filaments.update('nada', (f) => ({ ...f }))).toBeUndefined()
})

test('impressoras e canais vêm em ordem de nome (pt-BR, sem acento), não do id', async () => {
  const r = repos(db)
  const ch = (id: string, name: string) => ({ id, name, commissionPct: 0, fixedFeeCents: 0, updatedAt: '', deleted: false })
  await r.channels.save(ch('a', 'Venda direta'))
  await r.channels.save(ch('b', 'Shopee'))
  await r.channels.save(ch('c', 'Ácaro'))
  await r.channels.save(ch('d', 'mercado Livre'))
  expect((await r.channels.list()).map((c) => c.name)).toEqual(['Ácaro', 'mercado Livre', 'Shopee', 'Venda direta'])
  const pr = (id: string, name: string) => ({ id, name, powerW: 100, purchaseCents: 0, lifeHours: 1, maintenanceCentsPerHour: 0, updatedAt: '', deleted: false })
  await r.printers.save(pr('z1', 'Ender 3'))
  await r.printers.save(pr('a1', 'Bambu A1'))
  expect((await r.printers.list()).map((p) => p.name)).toEqual(['Bambu A1', 'Ender 3'])
})
