import { beforeEach, expect, test } from 'vitest'
import { PrintHubDB } from '../db/db'
import { repos } from '../db/repo'
import type { Filament, Spool } from '../domain/types'
import { buildSpoolViews, defaultSpoolPriceCents, spoolCentsPerGram, stockValue } from './stock'
import { consumeSpool, createSpools } from './stockService'
import { launchStockImport } from './importService'
import { buildPreviewRows } from './importPreview'

const fil = (extra: Partial<Filament> = {}): Filament => ({
  id: 'f1', brand: 'Voolt', type: 'PLA', colorName: 'Branco', colorHex: '#ffffff', pricePaidCents: 10000, spoolWeightG: 1000, archived: false, updatedAt: '', deleted: false, ...extra,
})
const spool = (extra: Partial<Spool> = {}): Spool => ({
  id: 's1', updatedAt: '', deleted: false, filamentId: 'f1', locationId: 'l1', code: 'R-001', initialNetG: 1000, tareG: 200,
  status: 'active', tagUid: null, notes: '', createdAt: '', ...extra,
})

let db: PrintHubDB
beforeEach(() => {
  db = new PrintHubDB(`test-${crypto.randomUUID()}`)
})

test('custo por grama: preço do rolo quando existe; rolo antigo usa o filamento', () => {
  expect(spoolCentsPerGram(spool({ pricePaidCents: 8000, initialNetG: 800 }), fil())).toBe(10)
  expect(spoolCentsPerGram(spool({ pricePaidCents: 12000 }), fil())).toBe(12)
  expect(spoolCentsPerGram(spool(), fil())).toBe(10) // sem preço próprio
  expect(spoolCentsPerGram(spool({ pricePaidCents: 0 }), fil())).toBe(10)
  expect(spoolCentsPerGram(spool(), undefined)).toBe(0)
  expect(defaultSpoolPriceCents(fil(), 750)).toBe(7500)
  expect(defaultSpoolPriceCents(undefined, 750)).toBe(0)
})

test('valor em estoque soma o restante de cada rolo ativo × o custo dele', async () => {
  const [a] = await createSpools({ filamentId: 'f1', locationId: 'l1', initialNetG: 1000, tareG: 200, pricePaidCents: 12000 }, undefined, db)
  const [b] = await createSpools({ filamentId: 'f1', locationId: 'l1', initialNetG: 1000, tareG: 200 }, undefined, db)
  await createSpools({ filamentId: 'f1', locationId: 'l1', initialNetG: 1000, tareG: 200 }, undefined, db).then(([c]) => repos(db).spools.update(c.id, (s) => ({ ...s, status: 'empty' })))
  await consumeSpool(a.id, 500, {}, db)
  const r = repos(db)
  expect((await r.spools.get(a.id))!.pricePaidCents).toBe(12000)
  expect((await r.spools.get(b.id))!.pricePaidCents).toBeUndefined()
  const views = buildSpoolViews(await r.spools.list(), await r.spoolEvents.list())
  // a: 500 g × 12 ¢/g = 6000; b: 1000 g × 10 ¢/g = 10000; vazio não conta
  expect(stockValue(views, [fil()])).toEqual({ cents: 16000, grams: 1500 })
})

test('lançar lista guarda o preço da compra em cada rolo', async () => {
  const rows = buildPreviewRows(
    [{ raw: 'x', lineNo: 1, ok: true, quantity: 2, brand: 'Novo', type: 'PLA', colorName: 'Azul', colorHex: '#0000ff', priceCents: 9000, netG: 1000 }],
    { filaments: [], defaultLocationId: 'l1' },
  )
  await launchStockImport('b1', rows, undefined, new Date(), db)
  const spools = await repos(db).spools.list()
  expect(spools.map((s) => s.pricePaidCents)).toEqual([9000, 9000])
})
