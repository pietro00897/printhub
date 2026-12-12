import { expect, test } from 'vitest'
import type { Filament } from '../domain/types'
import { parseStockList } from './importList'
import {
  appendRows, applyGroupPrice, autoPickedNotice, buildPreviewRows, groupNote, lineList, mirrorColor, needsAttention, priceConflictNotice, priceConflicts, shortcutLabel, unifyColors, NEW_FILAMENT, pickFilament, previewSummary, priceChange, reparseRow, rowErrors, type PreviewRow, type StockImportLine,
} from './importPreview'

const fil = (id: string, brand: string, type: string, colorName: string, colorHex: string, extra: Partial<Filament> = {}): Filament => ({
  id, brand, type, colorName, colorHex, pricePaidCents: 7900, spoolWeightG: 750, archived: false, updatedAt: '', deleted: false, ...extra,
})
const filaments = [
  fil('f1', 'Voolt', 'PETG', 'Preto', '#1a1a1a'),
  fil('f2', 'Voolt', 'PLA', 'Branco', '#ffffff'),
  fil('f3', 'Voolt', 'PLA', 'Branco gelo', '#f2f2f2'),
]
const ctx = { filaments, defaultLocationId: 'loc1' }
const line = (extra: Partial<StockImportLine>): StockImportLine => ({ raw: 'x', lineNo: 1, ok: true, quantity: 1, ...extra })

test('igual vira existe, com peso do filamento e local padrão', () => {
  const [r] = buildPreviewRows([line({ brand: 'voolt', type: 'petg', colorName: 'preto', priceCents: 8900 })], ctx)
  expect(r).toMatchObject({ status: 'existe', filamentId: 'f1', choice: 'existing', netG: 750, locationId: 'loc1', source: 'lista', quantity: 1, priceCents: 8900 })
  expect(r.candidates).toContain('f1')
})

test('novo', () => {
  const [r] = buildPreviewRows([line({ brand: 'Outra', type: 'ABS', colorName: 'Vermelho', colorHex: '#ff0000' })], ctx)
  expect(r).toMatchObject({ status: 'novo', filamentId: null, choice: 'new', netG: 1000, candidates: [] })
  expect(r.newFilament).toEqual({ brand: 'Outra', type: 'ABS', colorName: 'Vermelho', colorHex: '#ff0000', colorEstimated: false })
})

test('parecidos viram conferir; preselect escolhe o primeiro candidato', () => {
  const l = line({ brand: 'Voolt', type: 'PLA', colorName: 'Branco neve', colorHex: '#fafafa', locationId: 'loc2' })
  const [a] = buildPreviewRows([l], ctx)
  expect(a).toMatchObject({ status: 'conferir', filamentId: null, choice: null, locationId: 'loc2' })
  expect(a.candidates.length).toBeGreaterThan(1)
  const [b] = buildPreviewRows([l], { ...ctx, preselectConferir: true })
  expect(b).toMatchObject({ status: 'conferir', choice: 'existing', filamentId: a.candidates[0] })
})

test('não entendida e chaves estáveis com startKey', () => {
  const rows = buildPreviewRows([{ raw: 'zzz', lineNo: 4, ok: false }, line({ type: 'PLA' })], ctx, 10)
  expect(rows[0]).toMatchObject({ status: 'nao-entendi', lineNo: 4, raw: 'zzz', choice: null })
  expect(rows.map((r) => r.key)).toEqual(['row-10', 'row-11'])
  expect(appendRows(rows, rows.slice(0, 1))).toHaveLength(3)
})

test('sugestão de filamento (IA) é respeitada', () => {
  const [r] = buildPreviewRows([line({ type: 'PLA', filamentId: 'f2' })], ctx, 0)
  expect(r).toMatchObject({ status: 'existe', filamentId: 'f2' })
})

const base = (extra: Partial<PreviewRow>): PreviewRow => ({
  ...buildPreviewRows([line({ brand: 'Voolt', type: 'PETG', colorName: 'Preto' })], ctx)[0], ...extra,
})

test('erros da linha', () => {
  expect(rowErrors(base({}))).toEqual([])
  expect(rowErrors(base({ quantity: 0 }))).toContain('Use de 1 a 50.')
  expect(rowErrors(base({ quantity: 51 }))).toContain('Use de 1 a 50.')
  expect(rowErrors(base({ quantity: 1.5 }))).toContain('Use de 1 a 50.')
  expect(rowErrors(base({ netG: 0 }))).toContain('Informe o peso em gramas.')
  // existente sem preço é permitido; novo sem preço não
  expect(rowErrors(base({ priceCents: null }))).toEqual([])
  const novo = buildPreviewRows([line({ brand: 'A', type: 'ABS', colorName: 'Azul' })], ctx)[0]
  expect(rowErrors(novo)).toEqual(['Informe o preço.'])
  expect(rowErrors({ ...novo, priceCents: 5000, newFilament: { ...novo.newFilament, brand: ' ' } })).toEqual(['Informe marca, tipo e cor.'])
  const conf = buildPreviewRows([line({ brand: 'Voolt', type: 'PLA', colorName: 'Branco neve', colorHex: '#fafafa' })], ctx)[0]
  expect(rowErrors(conf)).toEqual(['Escolha o filamento.'])
  const nao = buildPreviewRows([{ raw: 'q', lineNo: 1, ok: false }], ctx)[0]
  expect(rowErrors(nao)).toEqual(['Linha não entendida.'])
})

test('priceChange', () => {
  expect(priceChange(base({ priceCents: 8900 }), filaments)).toEqual({ fromCents: 7900, toCents: 8900 })
  expect(priceChange(base({ priceCents: 7900 }), filaments)).toBeNull()
  expect(priceChange(base({ priceCents: null }), filaments)).toBeNull()
  const novo = buildPreviewRows([line({ type: 'ABS', colorName: 'Azul', priceCents: 1 })], ctx)[0]
  expect(priceChange(novo, filaments)).toBeNull()
})

test('summary', () => {
  const rows = buildPreviewRows([
    line({ brand: 'Voolt', type: 'PETG', colorName: 'Preto', quantity: 3 }),
    line({ brand: 'Voolt', type: 'PLA', colorName: 'Branco neve', colorHex: '#fafafa', lineNo: 2 }),
    { raw: 'q', lineNo: 3, ok: false },
    line({ type: 'ABS', colorName: 'Azul', brand: 'A', lineNo: 4, quantity: 2 }),
  ], ctx)
  expect(previewSummary(rows)).toEqual({ ready: 1, conferir: 1, naoEntendi: 1, totalSpools: 3, withErrors: 1, autoPicked: 0 })
})

test('reparseRow lê de novo mantendo chave e local', () => {
  const [bad] = buildPreviewRows([{ raw: 'zzz', lineNo: 7, ok: false }], { ...ctx, defaultLocationId: 'loc9' }, 5)
  const fixed = reparseRow(bad, '2 PETG preto 1kg Voolt 89', ctx)
  expect(fixed).toMatchObject({ key: 'row-5', lineNo: 7, status: 'existe', filamentId: 'f1', quantity: 2, locationId: 'loc9', raw: '2 PETG preto 1kg Voolt 89' })
  const still = reparseRow(bad, 'ainda nada', ctx)
  expect(still).toMatchObject({ key: 'row-5', status: 'nao-entendi', raw: 'ainda nada' })
})

test('integra com o leitor', () => {
  const { lines } = parseStockList('3 PETG preto 1kg Voolt 89\n2 PLA+ azul')
  const rows = buildPreviewRows(lines, ctx)
  expect(rows[0].status).toBe('existe')
  expect(rows[1].status).toBe('novo')
})

const confLine = line({ brand: 'Voolt', type: 'PLA', colorName: 'Branco neve', colorHex: '#fafafa', quantity: 2 })

test('D3: conferir pré-escolhido vem autoPicked, segue conferir e não tem erro', () => {
  const [r] = buildPreviewRows([confLine], { ...ctx, preselectConferir: true })
  expect(r).toMatchObject({ status: 'conferir', autoPicked: true, choice: 'existing' })
  expect(rowErrors(r)).toEqual([])
  const [plain] = buildPreviewRows([confLine], ctx)
  expect(plain.autoPicked).toBe(false)
  const [igual] = buildPreviewRows([line({ brand: 'Voolt', type: 'PETG', colorName: 'Preto' })], { ...ctx, preselectConferir: true })
  expect(igual.autoPicked).toBe(false)
})

test('D3: resumo conta autoPicked e as linhas seguem prontas', () => {
  const rows = buildPreviewRows([confLine, { ...confLine, lineNo: 2 }, line({ brand: 'Voolt', type: 'PETG', colorName: 'Preto', lineNo: 3 })], { ...ctx, preselectConferir: true })
  expect(previewSummary(rows)).toMatchObject({ ready: 3, conferir: 0, autoPicked: 2, totalSpools: 5 })
  expect(autoPickedNotice(2)).toBe('2 linhas com filamento escolhido automaticamente. Confira antes de lançar.')
  expect(autoPickedNotice(1)).toBe('1 linha com filamento escolhido automaticamente. Confira antes de lançar.')
  expect(autoPickedNotice(0)).toBe('')
})

test('D3: mexer no select zera autoPicked', () => {
  const [r] = buildPreviewRows([confLine], { ...ctx, preselectConferir: true })
  const other = r.candidates.find((id) => id !== r.filamentId) as string
  expect(pickFilament(r, other)).toMatchObject({ autoPicked: false, choice: 'existing', filamentId: other })
  expect(pickFilament(r, NEW_FILAMENT)).toMatchObject({ autoPicked: false, choice: 'new', filamentId: null })
  expect(pickFilament(r, '')).toMatchObject({ autoPicked: false, choice: null })
  expect(previewSummary([pickFilament(r, other)]).autoPicked).toBe(0)
})

test('F6: depois de mexer no select, conferir sai de "para conferir" e entra em "prontas"', () => {
  const [r] = buildPreviewRows([confLine], { ...ctx, preselectConferir: true })
  expect(needsAttention(r)).toBe(true)
  const other = r.candidates.find((id) => id !== r.filamentId) as string
  const touched = pickFilament(r, other)
  expect(touched.status).toBe('conferir')
  expect(needsAttention(touched)).toBe(false)
  expect(previewSummary([touched])).toMatchObject({ ready: 1, autoPicked: 0 })
  expect(needsAttention(pickFilament(r, ''))).toBe(true)
})

// ---- IA5: mesmo filamento com preços diferentes ----
const novo = (lineNo: number, priceCents: number | undefined, extra: Partial<StockImportLine> = {}) =>
  line({ lineNo, brand: 'Outra', type: 'PETG', colorName: 'Verde Limao', colorHex: '#00aa55', priceCents, netG: 1000, ...extra })
const sp = (t: string) => t.replace(/ /g, ' ')
const rowsFrom = (lines: StockImportLine[]) => buildPreviewRows(lines, ctx)

test('conflito: 89 e 95 no mesmo filamento novo; vale o maior e o grupo é por chave normalizada', () => {
  const rows = rowsFrom([novo(1, 8900), novo(2, 6000, { type: 'ABS' }), novo(3, 9500, { brand: 'outra', colorName: 'verde limao' })])
  const idx = priceConflicts(rows, filaments)
  expect(idx.conflicts).toHaveLength(1)
  const g = idx.conflicts[0]
  expect(g.lineNos).toEqual([1, 3])
  expect(g.effectiveCents).toBe(9500)
  expect(g.spoolWeightG).toBe(1000)
  expect([...idx.conflictKeys]).toEqual(['row-0', 'row-2'])
  expect(sp(groupNote(g))).toBe('Preços diferentes para o mesmo filamento nas linhas 1 e 3: R$ 89,00 e R$ 95,00. Se lançar assim, vale o maior, R$ 95,00.')
  expect(sp(shortcutLabel(g, rows[0]))).toBe('Usar R$ 89,00 nas 2 linhas')
  rows.forEach((r) => expect(rowErrors(r)).toEqual([]))
  expect(needsAttention(rows[0])).toBe(false)
  expect(needsAttention(rows[0], idx.conflictKeys)).toBe(true)
  expect(needsAttention(rows[1], idx.conflictKeys)).toBe(false)
})

test('existente repetido (mesmo filamentId): um preço só, o maior; note usa o do grupo', () => {
  const l = { brand: 'Voolt', type: 'PLA', colorName: 'Branco' }
  const rows = rowsFrom([line({ ...l, lineNo: 2, priceCents: 7900 }), line({ ...l, lineNo: 4, priceCents: 8500 }), line({ ...l, lineNo: 5, priceCents: 8200 })])
  const idx = priceConflicts(rows, filaments)
  const g = idx.conflicts[0]
  expect(g.isNew).toBe(false)
  expect(g.effectiveCents).toBe(8500)
  expect(sp(groupNote(g))).toBe('Preços diferentes para o mesmo filamento nas linhas 2, 4 e 5: R$ 79,00, R$ 85,00 e R$ 82,00. Se lançar assim, vale o maior, R$ 85,00.')
  // spoolWeightG do cadastro é 750: o preço gravado é o equivalente a 85/kg... em 750 g
  expect(g.spoolWeightG).toBe(750)
  rows.forEach((r) => expect(priceChange(r, filaments, idx)).toEqual({ fromCents: 7900, toCents: g.effectiveCents }))
})

test('R$/kg: 1 kg 89 com 500 g 44,50 não conflita; com 500 g 52 conflita e vale 104/kg no peso do carretel', () => {
  const same = priceConflicts(rowsFrom([novo(1, 8900), novo(2, 4450, { netG: 500 })]), filaments)
  expect(same.conflicts).toHaveLength(0)
  expect(same.groups).toHaveLength(1)
  const rows = rowsFrom([novo(1, 8900), novo(2, 5200, { netG: 500 })])
  const idx = priceConflicts(rows, filaments)
  const g = idx.conflicts[0]
  expect(g.sameWeight).toBe(false)
  expect(g.maxPerKg).toBe(10400)
  expect(g.spoolWeightG).toBe(1000)
  expect(g.effectiveCents).toBe(10400)
  expect(sp(groupNote(g))).toBe('Preços diferentes para o mesmo filamento nas linhas 1 e 2: R$ 89,00/kg e R$ 104,00/kg. Se lançar assim, vale o maior, R$ 104,00/kg.')
  expect(sp(shortcutLabel(g, rows[1]))).toBe('Usar R$ 104,00/kg nas 2 linhas')
})

test('arredondamento estável do equivalente ao peso do carretel', () => {
  // 333 g a R$ 10,00 = 3003,003 c/kg -> 3003; carretel de 1000 g vem da primeira linha
  const g = priceConflicts(rowsFrom([novo(1, 1000), novo(2, 1000, { netG: 333 })]), filaments).groups[0]
  expect(g.maxPerKg).toBe(3003)
  expect(g.effectiveCents).toBe(3003)
})

test('linha não entendi e linha sem preço ficam fora do grupo', () => {
  const l = { brand: 'Voolt', type: 'PLA', colorName: 'Branco' }
  const rows = rowsFrom([line({ ...l, lineNo: 1, priceCents: 8000 }), line({ ...l, lineNo: 2 }), { raw: 'zzz', lineNo: 3, ok: false }])
  const idx = priceConflicts(rows, filaments)
  expect(idx.byRow.has(rows[1].key)).toBe(false)
  expect(idx.byRow.has(rows[2].key)).toBe(false)
  expect(idx.groups[0].rows).toHaveLength(1)
  expect(idx.conflicts).toHaveLength(0)
})

test('atalho iguala o grupo e o conflito some; com pesos diferentes, cada linha recebe o preço do seu peso', () => {
  const rows = rowsFrom([novo(1, 8900), novo(2, 9500)])
  const g = priceConflicts(rows, filaments).conflicts[0]
  const done = applyGroupPrice(rows, g, rows[1])
  expect(done.rows.map((r) => r.priceCents)).toEqual([9500, 9500])
  expect(sp(done.status)).toBe('Preço R$ 95,00 aplicado às linhas 1 e 2.')
  expect(priceConflicts(done.rows, filaments).conflicts).toHaveLength(0)
  const mixed = rowsFrom([novo(1, 8900), novo(2, 5200, { netG: 500 })])
  const g2 = priceConflicts(mixed, filaments).conflicts[0]
  const d2 = applyGroupPrice(mixed, g2, mixed[1])
  expect(d2.rows.map((r) => r.priceCents)).toEqual([10400, 5200])
  expect(priceConflicts(d2.rows, filaments).conflicts).toHaveLength(0)
})

test('lista de linhas e textos da barra', () => {
  expect(lineList([1, 3])).toBe('1 e 3')
  expect(lineList([2, 4, 5])).toBe('2, 4 e 5')
  expect(lineList([1, 3, 7, 8, 9, 10])).toBe('1, 3, 7 e mais 3')
  expect(priceConflictNotice(0)).toBe('')
  expect(priceConflictNotice(1)).toBe('1 filamento com preços diferentes no lote. Se lançar assim, vale o maior preço.')
  expect(priceConflictNotice(2)).toBe('2 filamentos com preços diferentes no lote. Se lançar assim, vale o maior preço de cada um.')
})

test('muitos preços distintos viram "n preços, de a a b"', () => {
  const rows = rowsFrom([7000, 7500, 8000, 9500].map((p, i) => novo(i + 1, p)))
  expect(sp(groupNote(priceConflicts(rows, filaments).conflicts[0]))).toContain('4 preços, de R$ 70,00 a R$ 95,00. Se lançar assim, vale o maior, R$ 95,00.')
})

test('espelho da amostra no mesmo filamento novo e unificação na leitura', () => {
  const rows = rowsFrom([novo(1, 8900), novo(2, 9500), novo(3, 7000, { type: 'ABS' })])
  const m = mirrorColor(rows, 'row-1', '#ff0000')
  expect(m.lineNos).toEqual([1, 2])
  expect(m.rows.map((r) => r.newFilament.colorHex)).toEqual(['#ff0000', '#ff0000', '#00aa55'])
  expect(mirrorColor(rows, 'row-2', '#00ff00').lineNos).toEqual([])
  const diff = rowsFrom([novo(1, 8900), novo(2, 9500, { colorHex: '#aa0055' })])
  expect(unifyColors(diff).map((r) => r.newFilament.colorHex)).toEqual(['#00aa55', '#00aa55'])
})
