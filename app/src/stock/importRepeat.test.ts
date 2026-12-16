import { beforeEach, expect, test } from 'vitest'
import { PrintHubDB } from '../db/db'
import { repos } from '../db/repo'
import type { Filament } from '../domain/types'
import { buildPreviewRows, type PreviewRow, type StockImportLine } from './importPreview'
import { findRepeatedBatch, REPEAT_WINDOW_MS, repeatNotice } from './importRepeat'
import { launchStockImport } from './importService'

let db: PrintHubDB
beforeEach(() => {
  db = new PrintHubDB(`test-${crypto.randomUUID()}`)
})

const T = new Date(Date.UTC(2026, 11, 10, 15))
const line = (extra: Partial<StockImportLine>): StockImportLine => ({ raw: 'x', lineNo: 1, ok: true, quantity: 1, ...extra })
const LINES = [
  line({ lineNo: 1, brand: 'Voolt', type: 'PETG', colorName: 'Preto', colorHex: '#1a1a1a', priceCents: 8900, netG: 1000, quantity: 3 }),
  line({ lineNo: 2, brand: 'Outra', type: 'ABS', colorName: 'Vermelho', colorHex: '#d32f2f', priceCents: 9500, netG: 1000, quantity: 2 }),
]
const rowsOf = (lines: StockImportLine[], filaments: Filament[]): PreviewRow[] => buildPreviewRows(lines, { filaments, defaultLocationId: 'loc1' })

async function launchOnce() {
  await launchStockImport('b1', rowsOf(LINES, []), undefined, T, db)
  const r = repos(db)
  return { spools: await r.spools.list(), filaments: await r.filaments.list() }
}

test('a mesma lista lida de novo (filamentos agora existentes) acusa o lote anterior', async () => {
  const { spools, filaments } = await launchOnce()
  const again = rowsOf(LINES, filaments)
  expect(again.every((r) => r.choice === 'existing')).toBe(true)
  const hit = findRepeatedBatch(again, spools, filaments, 'b2', new Date(T.getTime() + 60_000))
  expect(hit).toMatchObject({ batchId: 'b1', firstCode: 'R-001', lastCode: 'R-005', spools: 5 })
  expect(repeatNotice(hit!)).toBe('Esta lista parece igual à lançada em 10/12 (R-001 a R-005). Lançar de novo cria mais carretéis.')
})

test('o mesmo lote (tentar de novo) não conta como repetido', async () => {
  const { spools, filaments } = await launchOnce()
  expect(findRepeatedBatch(rowsOf(LINES, filaments), spools, filaments, 'b1', T)).toBeNull()
})

test('quantidade, peso ou filamento diferentes não acusam', async () => {
  const { spools, filaments } = await launchOnce()
  const later = new Date(T.getTime() + 60_000)
  const qty = [LINES[0], { ...LINES[1], quantity: 3 }]
  const weight = [LINES[0], { ...LINES[1], netG: 750 }]
  const color = [LINES[0], { ...LINES[1], colorName: 'Azul', colorHex: '#1976d2' }]
  const fewer = [LINES[0]]
  for (const [name, ls] of Object.entries({ qty, weight, color, fewer })) {
    const rows = rowsOf(ls, filaments)
    expect([name, findRepeatedBatch(rows, spools, filaments, "b2", later), rows.map((r) => [r.choice, r.netG, r.quantity])]).toEqual([name, null, expect.anything()])
  }
})

test('lote fora da janela de 7 dias não acusa', async () => {
  const { spools, filaments } = await launchOnce()
  const late = new Date(T.getTime() + REPEAT_WINDOW_MS + 60_000)
  expect(findRepeatedBatch(rowsOf(LINES, filaments), spools, filaments, 'b2', late)).toBeNull()
})

test('linha sem filamento escolhido não acusa nada', async () => {
  const { spools, filaments } = await launchOnce()
  const rows = rowsOf(LINES, filaments).map((r, i) => (i === 0 ? { ...r, choice: null, filamentId: null } : r))
  expect(findRepeatedBatch(rows, spools, filaments, 'b2', T)).toBeNull()
})
