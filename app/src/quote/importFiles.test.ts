import { expect, test } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { QuoteContext } from './form'
import { baseName, importSummary, readImportFile, readImportFiles, reestimateRow, rowFromParsed } from './importFiles'
import { gcodeFile, tetraFile } from './testFixtures'
import { TEST_PRINTERS } from '../test/fixtures'

const abs = { ...SEED_FILAMENTS[0], id: 'abs', type: 'ABS', colorName: 'Branco' }
const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: [...SEED_FILAMENTS, abs], settings: SEED_SETTINGS }

test('um gcode, um STL e um arquivo corrompido', async () => {
  const rows = await readImportFiles([gcodeFile(), tetraFile(), new File(['lixo'], 'ruim.gcode')], ctx)
  expect(rows.map((r) => r.kind)).toEqual(['sliced', 'model', 'error'])
  const [sliced, model, bad] = rows
  expect(sliced).toMatchObject({ name: 'peca', hours: 2, estimated: false, quantity: 1 })
  expect(sliced.materials).toEqual([{ filamentId: 'seed-filament-pla', grams: 50 }])
  expect(model.name).toBe('tetra')
  expect(model.estimated).toBe(true)
  expect(model.volumeCm3).toBeCloseTo(166.667, 2)
  // 166,67 cm³ × 1,24 × 40% = 82,7 → 83 g; ÷ 15 g/h
  expect(model.materials).toEqual([{ filamentId: 'seed-filament-pla', grams: 83 }])
  expect(model.hours).toBeCloseTo(83 / 15, 6)
  expect(bad).toMatchObject({ kind: 'error', message: 'Não consegui ler este arquivo.', estimated: false })
})

test('STL corrompido e tipo não aceito viram erro', async () => {
  const stl = await readImportFile(new File(['lixo'], 'ruim.stl'), ctx)
  expect(stl).toMatchObject({ kind: 'error', message: 'Não consegui ler este arquivo.' })
  const txt = await readImportFile(new File(['x'], 'nota.txt'), ctx)
  expect(txt).toMatchObject({ kind: 'error', message: 'Este tipo de arquivo não é aceito.' })
})

test('trocar o filamento de uma linha estimada recalcula o peso', async () => {
  const model = await readImportFile(tetraFile(), ctx)
  const asAbs = reestimateRow(model, 'abs', ctx)
  // 166,67 × 1,04 × 40% = 69,3 → 69 g
  expect(asAbs.materials).toEqual([{ filamentId: 'abs', grams: 69 }])
  expect(asAbs.hours).toBeCloseTo(69 / 15, 6)
})

test('trocar o filamento de um fatiado não mexe nos gramas', async () => {
  const sliced = await readImportFile(gcodeFile(), ctx)
  expect(reestimateRow(sliced, 'abs', ctx).materials).toEqual([{ filamentId: 'abs', grams: 50 }])
})

test('modelo sem volume utilizável entra com 0 g e 0 h, ainda estimado', async () => {
  const open = `solid t
facet normal 0 0 1
outer loop
vertex 0 0 0
vertex 10 0 0
vertex 0 10 0
endloop
endfacet
endsolid t
`
  const row = await readImportFile(new File([open], 'aberta.stl'), ctx)
  expect(row).toMatchObject({ kind: 'model', estimated: true, hours: 0, message: 'Não deu para estimar — informe o peso.' })
  expect(row.materials[0].grams).toBe(0)
})

test('rowFromParsed troca a estimativa pelo valor exato', async () => {
  const model = await readImportFile(tetraFile(), ctx)
  const exact = rowFromParsed(model, { hours: 3, materials: [{ grams: 42 }], warnings: [] }, ctx)
  expect(exact).toMatchObject({ kind: 'sliced', estimated: false, hours: 3, message: undefined })
  expect(exact.materials).toEqual([{ filamentId: 'seed-filament-pla', grams: 42 }])
})

test('resumo da leitura', async () => {
  const rows = await readImportFiles([gcodeFile(), tetraFile(), new File(['lixo'], 'ruim.gcode')], ctx)
  expect(importSummary(rows)).toBe('3 arquivos lidos: 1 estimado, 1 com erro. O com erro não entra.')
  expect(importSummary([rows[0]])).toBe('1 arquivo lido.')
  expect(importSummary([rows[2]])).toBe('Nenhum arquivo pode entrar no orçamento. Remova os com erro ou escolha outros.')
})

test('rowFromParsed marca o filamento que não casou e a troca manual limpa a marca', async () => {
  const none = { ...ctx, filaments: ctx.filaments.map((f) => ({ ...f, archived: true })) }
  const model = await readImportFile(tetraFile(), ctx)
  const parsed = { hours: 3, materials: [{ grams: 42 }], warnings: [] }
  const row = rowFromParsed(model, parsed, none)
  expect(row.filamentUnmatched).toBe(true)
  expect(rowFromParsed(model, parsed, ctx).filamentUnmatched).toBeUndefined()
  expect(reestimateRow(row, 'abs', ctx).filamentUnmatched).toBeUndefined()
})

test('nome sugerido do arquivo troca _ e - por espaço e tira a extensão', () => {
  expect(baseName('suporte_vizinho.gcode')).toBe('suporte vizinho')
  expect(baseName('caixa-de-som__v2.gcode.3mf')).toBe('caixa de som v2')
  expect(baseName('Vaso Grande.stl')).toBe('Vaso Grande')
  expect(baseName('peca.gx')).toBe('peca')
})
