import { beforeEach, expect, test, vi } from 'vitest'
import { PrintHubDB } from '../db/db'
import { repos } from '../db/repo'
import type { Filament } from '../domain/types'
import { buildPreviewRows, type PreviewRow, type StockImportLine } from './importPreview'
import { launchStockImport, newBatchId } from './importService'
import { createSpools } from './stockService'

let db: PrintHubDB
beforeEach(() => {
  db = new PrintHubDB(`test-${crypto.randomUUID()}`)
})

const T = new Date(Date.UTC(2026, 0, 1))
const fil = (id: string, extra: Partial<Filament> = {}): Filament => ({
  id, brand: 'Voolt', type: 'PETG', colorName: 'Preto', colorHex: '#1a1a1a', pricePaidCents: 7900, spoolWeightG: 1000, archived: false, updatedAt: '', deleted: false, ...extra,
})
const line = (extra: Partial<StockImportLine>): StockImportLine => ({ raw: 'x', lineNo: 1, ok: true, quantity: 1, ...extra })
const ctxOf = (filaments: Filament[]) => ({ filaments, defaultLocationId: 'loc1' })
const rowsOf = (lines: StockImportLine[], filaments: Filament[] = []): PreviewRow[] => buildPreviewRows(lines, ctxOf(filaments))

test('cria filamentos novos e carretéis com códigos sequenciais, tara padrão e evento create', async () => {
  const rows = rowsOf([
    line({ lineNo: 1, brand: 'Novo', type: 'ABS', colorName: 'Azul', colorHex: '#0000ff', priceCents: 9000, netG: 800, quantity: 2 }),
    line({ lineNo: 2, brand: 'Novo', type: 'PLA', colorName: 'Rosa', colorHex: '#ff99cc', priceCents: 6000, quantity: 1 }),
  ])
  const res = await launchStockImport('b1', rows, undefined, T, db)
  expect(res).toEqual({ spoolsCreated: 3, firstCode: 'R-001', lastCode: 'R-003', filamentsCreated: 2, pricesUpdated: 0 })
  const fs = await repos(db).filaments.list()
  expect(fs).toHaveLength(2)
  expect(fs.find((f) => f.type === 'ABS')).toMatchObject({ brand: 'Novo', colorName: 'Azul', colorHex: '#0000ff', pricePaidCents: 9000, spoolWeightG: 800, archived: false })
  const spools = await repos(db).spools.list()
  expect(spools.map((s) => s.code).sort()).toEqual(['R-001', 'R-002', 'R-003'])
  expect(spools.every((s) => s.tareG === 200 && s.status === 'active' && s.locationId === 'loc1')).toBe(true)
  expect(spools.filter((s) => s.initialNetG === 800)).toHaveLength(2)
  const events = await repos(db).spoolEvents.list()
  expect(events).toHaveLength(3)
  expect(events.every((e) => e.kind === 'create' && e.toLocationId === 'loc1')).toBe(true)
  expect(await db.spools.where('dirty').equals(1).count()).toBe(3)
})

test('duas linhas do mesmo filamento novo criam um filamento só', async () => {
  const l = { brand: 'Voolt', type: 'PLA Silk', colorName: 'Dourado', colorHex: '#d4af37', priceCents: 12000 }
  const rows = rowsOf([line({ ...l, lineNo: 1, quantity: 2 }), line({ ...l, brand: 'voolt', colorName: 'dourado', lineNo: 2, quantity: 3 })])
  const res = await launchStockImport('b1', rows, undefined, T, db)
  expect(res).toMatchObject({ spoolsCreated: 5, filamentsCreated: 1 })
  expect(await repos(db).filaments.list()).toHaveLength(1)
  const ids = new Set((await repos(db).spools.list()).map((s) => s.filamentId))
  expect(ids.size).toBe(1)
})

test('existente com preço diferente atualiza o preço; igual não conta', async () => {
  const f1 = fil('f1')
  const f2 = fil('f2', { type: 'PLA', colorName: 'Branco', colorHex: '#ffffff', pricePaidCents: 5000 })
  await repos(db).filaments.save(f1)
  await repos(db).filaments.save(f2)
  const rows = rowsOf([
    line({ lineNo: 1, brand: 'Voolt', type: 'PETG', colorName: 'Preto', priceCents: 8900 }),
    line({ lineNo: 2, brand: 'Voolt', type: 'PLA', colorName: 'Branco', priceCents: 5000 }),
    line({ lineNo: 3, brand: 'Voolt', type: 'PLA', colorName: 'Branco' }),
  ], [f1, f2])
  const res = await launchStockImport('b1', rows, undefined, T, db)
  expect(res).toMatchObject({ spoolsCreated: 3, filamentsCreated: 0, pricesUpdated: 1 })
  expect((await repos(db).filaments.get('f1'))?.pricePaidCents).toBe(8900)
  expect((await repos(db).filaments.get('f2'))?.pricePaidCents).toBe(5000)
})

test('tara: usa a última tara daquele filamento', async () => {
  await repos(db).filaments.save(fil('f1'))
  await createSpools({ filamentId: 'f1', locationId: 'loc1', initialNetG: 1000, tareG: 245 }, new Date(Date.UTC(2025, 0, 1)), db)
  const rows = rowsOf([line({ brand: 'Voolt', type: 'PETG', colorName: 'Preto', quantity: 2 })], [fil('f1')])
  const res = await launchStockImport('b1', rows, undefined, T, db)
  expect(res).toMatchObject({ firstCode: 'R-002', lastCode: 'R-003' })
  const created = (await repos(db).spools.list()).filter((s) => s.code !== 'R-001')
  expect(created.map((s) => s.tareG)).toEqual([245, 245])
})

test('idempotente: mesmo batchId não duplica nada nem atualiza preço de novo', async () => {
  await repos(db).filaments.save(fil('f1'))
  const rows = rowsOf([
    line({ lineNo: 1, brand: 'Voolt', type: 'PETG', colorName: 'Preto', priceCents: 8900, quantity: 2 }),
    line({ lineNo: 2, brand: 'Nova', type: 'ABS', colorName: 'Azul', priceCents: 7000 }),
  ], [fil('f1')])
  await launchStockImport('b1', rows, undefined, T, db)
  const again = await launchStockImport('b1', rows, undefined, T, db)
  expect(again).toEqual({ spoolsCreated: 0, firstCode: null, lastCode: null, filamentsCreated: 0, pricesUpdated: 0 })
  expect(await repos(db).spools.list()).toHaveLength(3)
  expect(await repos(db).spoolEvents.list()).toHaveLength(3)
  expect(await repos(db).filaments.list()).toHaveLength(2)
  // outro lote cria de novo
  const other = await launchStockImport('b2', rows, undefined, T, db)
  expect(other.spoolsCreated).toBe(3)
})

test('linhas anexadas com o mesmo lineNo não colidem', async () => {
  const a = buildPreviewRows([line({ brand: 'A', type: 'ABS', colorName: 'Azul', priceCents: 100 })], ctxOf([]), 0)
  const b = buildPreviewRows([line({ brand: 'B', type: 'ABS', colorName: 'Verde', priceCents: 100 })], ctxOf([]), 1)
  const res = await launchStockImport('b1', [...a, ...b], undefined, T, db)
  expect(res.spoolsCreated).toBe(2)
})

test('falha no meio: nada é gravado', async () => {
  await repos(db).filaments.save(fil('f1'))
  const rows = rowsOf([
    line({ lineNo: 1, brand: 'Voolt', type: 'PETG', colorName: 'Preto', priceCents: 9900, quantity: 2 }),
    line({ lineNo: 2, brand: 'Nova', type: 'ABS', colorName: 'Azul', priceCents: 7000, quantity: 2 }),
  ], [fil('f1')])
  const real = db.spoolEvents.put.bind(db.spoolEvents)
  let n = 0
  vi.spyOn(db.spoolEvents, 'put').mockImplementation(((...a: Parameters<typeof real>) => {
    if (++n === 3) throw new Error('boom')
    return real(...a)
  }) as typeof db.spoolEvents.put)
  await expect(launchStockImport('b1', rows, undefined, T, db)).rejects.toThrow()
  vi.restoreAllMocks()
  expect(await db.spools.count()).toBe(0)
  expect(await db.spoolEvents.count()).toBe(0)
  expect(await db.filaments.count()).toBe(1)
  expect((await repos(db).filaments.get('f1'))?.pricePaidCents).toBe(7900)
})

test('recusa linha com erro e filamento escolhido que não existe', async () => {
  const bad = rowsOf([line({ brand: 'A', type: 'ABS', colorName: 'Azul' })]) // novo sem preço
  await expect(launchStockImport('b1', bad, undefined, T, db)).rejects.toThrow()
  const ghost: PreviewRow = { ...rowsOf([line({ brand: 'A', type: 'ABS', colorName: 'Azul', priceCents: 100 })])[0], choice: 'existing', filamentId: 'nao-existe' }
  await expect(launchStockImport('b1', [ghost], undefined, T, db)).rejects.toThrow()
  expect(await db.spools.count()).toBe(0)
})

test('newBatchId gera ids diferentes', () => {
  expect(newBatchId()).not.toBe(newBatchId())
})

test('D3: linha conferir com filamento escolhido automaticamente lança sem bloquear', async () => {
  const fs = [fil('f1', { colorName: 'Branco', colorHex: '#ffffff' }), fil('f2', { colorName: 'Branco gelo', colorHex: '#f2f2f2' })]
  await Promise.all(fs.map((f) => repos(db).filaments.save(f)))
  const rows = buildPreviewRows([line({ brand: 'Voolt', type: 'PETG', colorName: 'Branco neve', colorHex: '#fafafa', quantity: 2 })], { ...ctxOf(fs), preselectConferir: true })
  expect(rows[0]).toMatchObject({ status: 'conferir', autoPicked: true })
  const res = await launchStockImport('b-auto', rows, fs, T, db)
  expect(res.spoolsCreated).toBe(2)
})

test('IA4: recusa linha com dúvida do leitor ainda aberta e nada é gravado', async () => {
  const rows = rowsOf([line({ brand: 'Novo', type: 'ABS', colorName: 'Azul', colorHex: '#0000ff', priceCents: 9000, uncertain: ['priceCents'] })])
  await expect(launchStockImport('b-doubt', rows, undefined, T, db)).rejects.toThrow(/dúvida/)
  expect(await repos(db).spools.list()).toHaveLength(0)
  expect(await repos(db).filaments.list()).toHaveLength(0)
  const ok = rows.map((r) => ({ ...r, uncertain: [] }))
  expect((await launchStockImport('b-doubt', ok, undefined, T, db)).spoolsCreated).toBe(1)
})

test('IA5: mesmo filamento novo com 89 e 95 grava 9500 uma vez só; hex da primeira linha', async () => {
  const l = { brand: 'Voolt', type: 'PETG', colorName: 'Preto', priceCents: 0, colorHex: '#00aa55' }
  const rows = rowsOf([line({ ...l, priceCents: 8900, lineNo: 1 }), line({ ...l, priceCents: 9500, lineNo: 3, colorHex: '#aa0055' })])
  const res = await launchStockImport('b1', rows, undefined, T, db)
  expect(res).toMatchObject({ filamentsCreated: 1, spoolsCreated: 2 })
  const [f] = await repos(db).filaments.list()
  expect(f).toMatchObject({ pricePaidCents: 9500, spoolWeightG: 1000, colorHex: '#00aa55' })
})

test('IA5: existente repetido com 85 e 82 grava 8500, não o da última linha', async () => {
  const f = fil('f1', { type: 'PLA', colorName: 'Branco', pricePaidCents: 7900 })
  await repos(db).filaments.save(f)
  const l = { brand: 'Voolt', type: 'PLA', colorName: 'Branco' }
  const rows = rowsOf([line({ ...l, priceCents: 8500, lineNo: 4 }), line({ ...l, priceCents: 8200, lineNo: 5 })], [f])
  const res = await launchStockImport('b1', rows, undefined, T, db)
  expect(res).toMatchObject({ pricesUpdated: 1, spoolsCreated: 2 })
  expect((await repos(db).filaments.get('f1'))?.pricePaidCents).toBe(8500)
})

test('IA5: pesos diferentes grava o equivalente ao maior R$/kg no peso do carretel', async () => {
  const l = { brand: 'Voolt', type: 'PETG', colorName: 'Preto' }
  const rows = rowsOf([line({ ...l, priceCents: 8900, netG: 1000, lineNo: 1 }), line({ ...l, priceCents: 5200, netG: 500, lineNo: 2 })])
  await launchStockImport('b1', rows, undefined, T, db)
  const [f] = await repos(db).filaments.list()
  expect(f).toMatchObject({ pricePaidCents: 10400, spoolWeightG: 1000 })
  expect((await repos(db).spools.list()).map((s) => s.initialNetG).sort((a, b) => a - b)).toEqual([500, 1000])
})

test('IA5: mesmo R$/kg com pesos diferentes não muda o preço do existente', async () => {
  const f = fil('f1', { pricePaidCents: 8900 })
  await repos(db).filaments.save(f)
  const l = { brand: 'Voolt', type: 'PETG', colorName: 'Preto' }
  const rows = rowsOf([line({ ...l, priceCents: 8900, lineNo: 1 }), line({ ...l, priceCents: 4450, netG: 500, lineNo: 2 })], [f])
  const res = await launchStockImport('b1', rows, undefined, T, db)
  expect(res.pricesUpdated).toBe(0)
  expect((await repos(db).filaments.get('f1'))?.pricePaidCents).toBe(8900)
})
