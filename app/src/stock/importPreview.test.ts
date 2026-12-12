import { expect, test } from 'vitest'
import type { Filament } from '../domain/types'
import { parseStockList } from './importList'
import {
  appendRows, autoPickedNotice, renumberRows, clearDoubt, confirmDoubts, DOUBT_BLOCKS_LAUNCH, doubtNames, doubtNote, hasOpenDoubt, buildPreviewRows, needsAttention, NEW_FILAMENT, pickFilament, previewSummary, priceChange, reparseRow, rowErrors, type PreviewRow, type StockImportLine,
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
  const [fixed, ...more] = reparseRow(bad, '2 PETG preto 1kg Voolt 89', ctx)
  expect(more).toEqual([])
  expect(fixed).toMatchObject({ key: 'row-5', lineNo: 7, status: 'existe', filamentId: 'f1', quantity: 2, locationId: 'loc9', raw: '2 PETG preto 1kg Voolt 89' })
  const [still] = reparseRow(bad, 'ainda nada', ctx)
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

// ---------- IA4: dúvida do leitor ----------

const doubtLine = line({ brand: 'Voolt', type: 'PETG', colorName: 'Preto', quantity: 4, priceCents: 9500, uncertain: ['priceCents', 'quantity'] })

test('IA4: a dúvida do leitor vai para a linha (em ordem fixa) e some do rascunho antigo como []', () => {
  const [r] = buildPreviewRows([doubtLine], ctx)
  expect(r.uncertain).toEqual(['quantity', 'priceCents'])
  expect(buildPreviewRows([line({ type: 'PLA' })], ctx)[0].uncertain).toEqual([])
  expect(buildPreviewRows([{ raw: 'q', lineNo: 1, ok: false }], ctx)[0].uncertain).toEqual([])
})

test('IA4 D5=A: linha com dúvida precisa de atenção, não conta como pronta e entra em "conferir"', () => {
  expect(DOUBT_BLOCKS_LAUNCH).toBe(true)
  const [r] = buildPreviewRows([doubtLine], ctx)
  expect(r.status).toBe('existe')
  expect(hasOpenDoubt(r)).toBe(true)
  expect(needsAttention(r)).toBe(true)
  expect(rowErrors(r)).toEqual([])
  expect(previewSummary([r])).toMatchObject({ ready: 0, conferir: 1, totalSpools: 0 })
  expect(previewSummary([confirmDoubts(r)])).toMatchObject({ ready: 1, conferir: 0, totalSpools: 4 })
})

test('IA4: uma linha com dúvida e sem filamento escolhido conta uma vez só em "conferir"', () => {
  const [r] = buildPreviewRows([{ ...confLine, uncertain: ['quantity'] }], ctx)
  expect(r.choice).toBeNull()
  expect(previewSummary([r]).conferir).toBe(1)
})

test('IA4: clearDoubt tira só um campo; confirmDoubts tira todos', () => {
  const [r] = buildPreviewRows([doubtLine], ctx)
  expect(clearDoubt(r, 'quantity').uncertain).toEqual(['priceCents'])
  expect(clearDoubt(clearDoubt(r, 'quantity'), 'priceCents').uncertain).toEqual([])
  expect(clearDoubt(r, 'netG')).toBe(r)
  expect(confirmDoubts(r).uncertain).toEqual([])
})

test('IA4: textos da nota e dos nomes', () => {
  expect(doubtNote(['quantity'])).toBe('Confira a quantidade: o texto deixou dúvida.')
  expect(doubtNote(['netG'])).toBe('Confira o peso: o texto deixou dúvida.')
  expect(doubtNote(['priceCents'])).toBe('Confira o preço: o texto deixou dúvida.')
  expect(doubtNote(['priceCents', 'quantity'])).toBe('Confira a quantidade e o preço: o texto deixou dúvida.')
  expect(doubtNote(['priceCents', 'netG', 'quantity'])).toBe('Confira a quantidade, o peso e o preço: o texto deixou dúvida.')
  expect(doubtNames(['priceCents', 'quantity'])).toBe('quantidade e preço')
})

test('IA4: appendRows renumera em sequência (duas compras da mesma linha do texto não repetem número)', () => {
  const rows = buildPreviewRows([line({ type: 'PETG', lineNo: 1 }), line({ type: 'PLA', lineNo: 1 })], ctx)
  expect(rows.map((r) => r.lineNo)).toEqual([1, 1])
  const first = appendRows([], rows)
  expect(first.map((r) => r.lineNo)).toEqual([1, 2])
  const more = appendRows(first, buildPreviewRows([line({ type: 'ABS', lineNo: 1 }), line({ type: 'ABS', lineNo: 3 })], ctx, 2))
  expect(more.map((r) => r.lineNo)).toEqual([1, 2, 3, 4])
})

test('IA4: reparseRow devolve TODAS as compras; a primeira mantém chave e número', () => {
  const [bad] = buildPreviewRows([{ raw: 'zzz', lineNo: 2, ok: false }], ctx, 1)
  const out = reparseRow(bad, 'PETG azul 1kg x4 R$ 95 cada e 2 PLA branco R$ 79', ctx, 10, 6)
  expect(out).toHaveLength(2)
  expect(out[0]).toMatchObject({ key: 'row-1', lineNo: 2 })
  expect(out[1]).toMatchObject({ key: 'row-10', lineNo: 6 })
  expect(new Set(out.map((r) => r.key)).size).toBe(2)
})

test('IA4: "PLA preto e branco Voolt 79" continua uma compra só', () => {
  const { lines } = parseStockList('PLA preto e branco Voolt 79')
  expect(lines).toHaveLength(1)
})

test('IA4: o leitor passa a dúvida para a prévia', () => {
  const { lines } = parseStockList('comprei 3 carretéis de PETG preto 1 kg da Voolt por R$ 89 ou 90')
  const rows = buildPreviewRows(lines, ctx)
  expect(rows.some((r) => r.uncertain.length > 0)).toBe(true)
})

test('IA4: renumberRows numera pela posição e mantém as chaves', () => {
  const rows = buildPreviewRows([line({ type: 'PETG', lineNo: 1 }), line({ type: 'PLA', lineNo: 5 }), line({ type: 'ABS', lineNo: 9 })], ctx)
  const out = renumberRows([rows[0], rows[1], rows[1], rows[2]].map((r, i) => ({ ...r, key: `k${i}` })))
  expect(out.map((r) => r.lineNo)).toEqual([1, 2, 3, 4])
  expect(out.map((r) => r.key)).toEqual(['k0', 'k1', 'k2', 'k3'])
})
