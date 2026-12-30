import { expect, test } from 'vitest'
import { calculateQuoteItems } from '../calc/calculateQuoteItems'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { Quote } from '../domain/types'
import { buildItemsCalcInput, emptyForm, emptyItem, type QuoteContext, type QuoteForm } from './form'
import { normalizeQuote } from './items'
import { buildQuoteRecord, duplicateQuote } from './record'
import { TEST_PRINTERS } from '../test/fixtures'

const img = { dataUrl: 'data:image/jpeg;base64,AAA', source: 'upload' as const }

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const item1 = { ...emptyItem(ctx), hoursText: '2h', materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 40 }] }
const form: QuoteForm = { ...emptyForm(ctx), customer: 'Ana', description: 'Vaso', items: [item1] }
const calc = (f: QuoteForm) => calculateQuoteItems(buildItemsCalcInput(f, ctx)!)
const breakdown = calc(form)

const item2 = { ...emptyItem(ctx), name: 'Tampa', quantity: 3, hoursText: '1h30', materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 15 }] }
const form2Items: QuoteForm = { ...form, items: [{ ...item1, name: 'Corpo' }, item2] }
const breakdown2Items = calc(form2Items)

test('novo orçamento nasce rascunho com snapshot e token', () => {
  const q = buildQuoteRecord(form, ctx, breakdown, undefined, '2026-10-13T10:00:00.000Z')
  expect(q.status).toBe('draft')
  expect(q.items![0].printHours).toBe(2)
  expect(q.publicToken).toMatch(/^[0-9a-f]{32}$/)
  expect(q.createdAt).toBe('2026-10-13T10:00:00.000Z')
  expect(q.snapshot?.breakdown).toEqual(breakdown)
  expect(q.snapshot?.items?.[0].printerName).toBe(TEST_PRINTERS[0].name)
  expect(q.snapshot?.items?.[0].materials).toEqual([{ label: 'PLA Preto (Genérico)', grams: 40, pricePerKgCents: 10000 }])
  expect(q.snapshot?.marginPct).toBe(SEED_SETTINGS.marginPct)
})

test('buildQuoteRecord grava items, snapshot.items e os campos antigos espelhados (apps antigos)', () => {
  const rec = buildQuoteRecord(form2Items, ctx, breakdown2Items)
  expect(rec.items).toHaveLength(2)
  expect(rec.items![1]).toMatchObject({ id: item2.id, name: 'Tampa', quantity: 3, printHours: 1.5, unitPriceCents: null })
  expect(rec.snapshot!.items!.map((x) => x.subtotalCents)).toEqual(breakdown2Items.items.map((x) => x.subtotalCents))
  expect(rec.snapshot!.items!.map((x) => x.name)).toEqual(['Corpo', 'Tampa'])
  expect(rec.quantity).toBe(item1.quantity)
  expect(rec.printerId).toBe(item1.printerId)
  expect(rec.printHours).toBe(2)
  expect(rec.laborHours).toBe(item1.laborHours)
  expect(rec.materials).toEqual(item1.materials)
  expect(rec.finalPriceCents).toBe(breakdown2Items.finalPriceCents)
})

test('1 item: finalPriceCents espelhado é unitário editado x quantidade, ou null', () => {
  expect(buildQuoteRecord(form, ctx, breakdown).finalPriceCents).toBeNull()
  const edited: QuoteForm = { ...form, items: [{ ...item1, quantity: 2, unitPriceCents: 5000 }] }
  expect(buildQuoteRecord(edited, ctx, calc(edited)).finalPriceCents).toBe(10000)
})

test('normalizeQuote prefere items aos campos espelhados', () => {
  const rec = buildQuoteRecord(form2Items, ctx, breakdown2Items)
  const n = normalizeQuote(rec)
  expect(n.items).toEqual(rec.items)
  expect(n.items).toHaveLength(2)
})

test('duplicateQuote mantém espelhos consistentes', () => {
  const copy = duplicateQuote(buildQuoteRecord(form2Items, ctx, breakdown2Items))
  expect(copy.quantity).toBe(copy.items![0].quantity)
  expect(copy.printerId).toBe(copy.items![0].printerId)
  expect(copy.materials).toEqual(copy.items![0].materials)
  expect(copy.finalPriceCents).toBe(breakdown2Items.finalPriceCents)
})

test('regravar sem mudar o que vai no PDF mantém id, token, data de criação e o PDF', () => {
  const first = { ...buildQuoteRecord(form, ctx, breakdown, undefined, '2026-10-13T10:00:00.000Z'), pdfUrl: 'https://x.pdf' }
  const again = buildQuoteRecord({ ...form, id: first.id, items: [{ ...item1, laborHours: 0 }] }, ctx, breakdown, first, '2026-10-13T11:00:00.000Z')
  expect(again.id).toBe(first.id)
  expect(again.publicToken).toBe(first.publicToken)
  expect(again.createdAt).toBe(first.createdAt)
  expect(again.pdfUrl).toBe('https://x.pdf')
})

test('mudar cliente, descrição, quantidade ou preço final invalida o PDF', () => {
  const first = { ...buildQuoteRecord(form, ctx, breakdown), pdfUrl: 'https://x.pdf' }
  const qty = { ...form, items: [{ ...item1, quantity: 2 }] }
  const priced = { ...form, items: [{ ...item1, unitPriceCents: breakdown.items[0].unitPriceCents + 100 }] }
  expect(buildQuoteRecord({ ...form, customer: 'Bia' }, ctx, breakdown, first).pdfUrl).toBeNull()
  expect(buildQuoteRecord({ ...form, description: 'Copo' }, ctx, breakdown, first).pdfUrl).toBeNull()
  expect(buildQuoteRecord(qty, ctx, calc(qty), first).pdfUrl).toBeNull()
  expect(buildQuoteRecord(priced, ctx, calc(priced), first).pdfUrl).toBeNull()
})

test('mudar a quantidade de um item invalida o PDF', () => {
  const first = { ...buildQuoteRecord(form2Items, ctx, breakdown2Items), pdfUrl: 'https://x.pdf' }
  expect(buildQuoteRecord(form2Items, ctx, breakdown2Items, first).pdfUrl).toBe('https://x.pdf')
  const changed = { ...form2Items, items: [form2Items.items[0], { ...item2, quantity: 4 }] }
  expect(buildQuoteRecord(changed, ctx, calc(changed), first).pdfUrl).toBeNull()
})

test('mudar o nome de um item, ou o número de itens, invalida o PDF', () => {
  const first = { ...buildQuoteRecord(form2Items, ctx, breakdown2Items), pdfUrl: 'https://x.pdf' }
  const renamed = { ...form2Items, items: [form2Items.items[0], { ...item2, name: 'Base' }] }
  expect(buildQuoteRecord(renamed, ctx, calc(renamed), first).pdfUrl).toBeNull()
  const fewer = { ...form2Items, items: [form2Items.items[0]] }
  expect(buildQuoteRecord(fewer, ctx, calc(fewer), first).pdfUrl).toBeNull()
})

test('orçamento antigo sem snapshot.items compara quantidade e total', () => {
  const legacy = {
    id: 'q1', customer: 'Ana', description: 'Vaso', quantity: 1, channelId: SEED_CHANNELS[0].id, printerId: TEST_PRINTERS[0].id,
    printHours: 2, laborHours: 0, packagingCents: 0, shippingCents: 0, materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 40 }],
    overrides: {}, finalPriceCents: null, status: 'draft', publicToken: 't', pdfUrl: 'https://x.pdf',
    snapshot: { breakdown, channelName: '', energyCentsPerKwh: 0, laborCentsPerHour: 0, failureRatePct: 0, marginPct: 0 },
    createdAt: '', updatedAt: '', deleted: false,
  } satisfies Quote
  expect(buildQuoteRecord(form, ctx, breakdown, legacy).pdfUrl).toBe('https://x.pdf')
  const qty = { ...form, items: [{ ...item1, quantity: 2 }] }
  expect(buildQuoteRecord(qty, ctx, calc(qty), legacy).pdfUrl).toBeNull()
})

test('duplicar cria rascunho novo', () => {
  const sent = { ...buildQuoteRecord(form, ctx, breakdown), status: 'sent' as const, pdfUrl: 'https://x.pdf' }
  const copy = duplicateQuote(sent, '2026-10-14T00:00:00.000Z')
  expect(copy.id).not.toBe(sent.id)
  expect(copy.publicToken).not.toBe(sent.publicToken)
  expect(copy.status).toBe('draft')
  expect(copy.pdfUrl).toBeNull()
  expect(copy.customer).toBe('Ana')
})

test('duplicateQuote gera ids novos nos itens', () => {
  const orig = buildQuoteRecord(form2Items, ctx, breakdown2Items)
  const copy = duplicateQuote(orig)
  expect(copy.items).toHaveLength(2)
  expect(copy.items!.map((i) => i.id)).not.toEqual(orig.items!.map((i) => i.id))
  expect(copy.items!.every((i) => !orig.items!.some((o) => o.id === i.id))).toBe(true)
  expect(copy.items!.map((i) => i.name)).toEqual(['Corpo', 'Tampa'])
  expect(copy.snapshot!.items!.map((x) => x.itemId)).toEqual(copy.items!.map((i) => i.id))
})

test('grava imagem, estilo e congela a imagem no snapshot', () => {
  const f: QuoteForm = { ...form, pdfStyle: 'vitrine', showImages: true, items: [{ ...item1, image: img }] }
  const rec = buildQuoteRecord(f, ctx, calc(f))
  expect(rec.items![0].image).toEqual(img)
  expect(rec.pdfStyle).toBe('vitrine')
  expect(rec.showImages).toBe(true)
  expect(rec.snapshot!.items![0].imageDataUrl).toBe(img.dataUrl)
  expect(rec.snapshot!.showImages).toBe(true)
  expect(rec.snapshot!.pdfStyle).toBe('vitrine')
  const plain = buildQuoteRecord(form, ctx, breakdown)
  expect(plain.snapshot!.items![0].imageDataUrl).toBeNull()
  expect(plain.snapshot!.showImages).toBe(false)
})

test('trocar a imagem, o estilo ou showImages invalida o PDF', () => {
  const base: QuoteForm = { ...form, items: [{ ...item1, image: img }] }
  const first = { ...buildQuoteRecord(base, ctx, calc(base)), pdfUrl: 'https://x.pdf' }
  const again = (f: QuoteForm) => buildQuoteRecord(f, ctx, calc(f), first).pdfUrl
  expect(again(base)).toBe('https://x.pdf')
  expect(again({ ...base, items: [{ ...item1, image: { ...img, dataUrl: 'data:image/jpeg;base64,BBB' } }] })).toBeNull()
  expect(again({ ...base, items: [{ ...item1, image: null }] })).toBeNull()
  expect(again({ ...base, pdfStyle: 'claro' })).toBeNull()
  expect(again({ ...base, showImages: false })).toBeNull()
})

test('sem imagem visível, trocar o estilo não invalida o PDF', () => {
  const firstOf = (f: QuoteForm) => ({ ...buildQuoteRecord(f, ctx, calc(f)), pdfUrl: 'https://x.pdf' })
  const again = (f: QuoteForm, first: Quote) => buildQuoteRecord(f, ctx, calc(f), first).pdfUrl
  const semImagem: QuoteForm = { ...form, pdfStyle: null }
  expect(again({ ...semImagem, pdfStyle: 'vitrine' }, firstOf(semImagem))).toBe('https://x.pdf')
  const vitrine: QuoteForm = { ...form, pdfStyle: 'vitrine' }
  expect(again({ ...vitrine, pdfStyle: 'claro' }, firstOf(vitrine))).toBe('https://x.pdf')
  const oculta: QuoteForm = { ...form, showImages: false, pdfStyle: null, items: [{ ...item1, image: img }] }
  expect(again({ ...oculta, pdfStyle: 'claro' }, firstOf(oculta))).toBe('https://x.pdf')
})

test('trocar o estilo padrão das Config não invalida o PDF', () => {
  const base: QuoteForm = { ...form, pdfStyle: null, items: [{ ...item1, image: img }] }
  const first = { ...buildQuoteRecord(base, ctx, calc(base)), pdfUrl: 'https://x.pdf' }
  const ctx2 = { ...ctx, settings: { ...ctx.settings, pdfStyle: 'claro' as const } }
  expect(buildQuoteRecord(base, ctx2, calc(base), first).pdfUrl).toBe('https://x.pdf')
})

test('duplicateQuote mantém imagens, showImages e pdfStyle', () => {
  const f: QuoteForm = { ...form, pdfStyle: 'compacto', showImages: true, items: [{ ...item1, image: img }] }
  const copy = duplicateQuote(buildQuoteRecord(f, ctx, calc(f)))
  expect(copy.items![0].image).toEqual(img)
  expect(copy.showImages).toBe(true)
  expect(copy.pdfStyle).toBe('compacto')
})

test('grava estimated só quando verdadeiro', () => {
  const f = { ...emptyForm(ctx), items: [{ ...item1, estimated: true }, { ...emptyItem(ctx), hoursText: '1h' }] }
  const rec = buildQuoteRecord(f, ctx, calc(f))
  expect(rec.items?.[0].estimated).toBe(true)
  expect(rec.items?.[1].estimated).toBeUndefined()
})

test('duplicateQuote marca a cópia com " (cópia)" para não ficar idêntica na lista', () => {
  expect(duplicateQuote(buildQuoteRecord(form, ctx, breakdown)).description).toBe('Vaso (cópia)')
  // sem descrição e com 1 item: o nome do item leva a marca
  const solo = duplicateQuote(buildQuoteRecord({ ...form, description: '', items: [{ ...item1, name: 'Copo' }] }, ctx, breakdown))
  expect(solo.description).toBe('')
  expect(solo.items![0].name).toBe('Copo (cópia)')
  // sem descrição e com vários itens: a descrição recebe o título
  const many = duplicateQuote(buildQuoteRecord({ ...form2Items, description: '' }, ctx, breakdown2Items))
  expect(many.description).toBe('Corpo e mais 1 item (cópia)')
  expect(many.items!.map((i) => i.name)).toEqual(['Corpo', 'Tampa'])
})

test('preço final digitado com quantidade 3 grava o total exato no espelho antigo', () => {
  const edited: QuoteForm = { ...form, items: [{ ...item1, quantity: 3, unitPriceCents: 10000 / 3 }] }
  const rec = buildQuoteRecord(edited, ctx, calc(edited))
  expect(rec.finalPriceCents).toBe(10000)
  expect(rec.snapshot!.breakdown.finalPriceCents).toBe(10000)
})

test('desconto: gravado no orçamento e no snapshot, volta ao formulário; sem desconto o registro fica como antes', async () => {
  const { formFromQuote } = await import('./form')
  const withDiscount: QuoteForm = { ...form, discount: { kind: 'pct', value: 10 } }
  const b = calc(withDiscount)
  const rec = buildQuoteRecord(withDiscount, ctx, b)
  expect(rec.discount).toEqual({ kind: 'pct', value: 10 })
  expect(rec.snapshot!.breakdown.discountCents).toBe(b.discountCents)
  expect(rec.snapshot!.items![0].subtotalCents).toBe(b.finalPriceCents)
  expect(formFromQuote(rec).discount).toEqual({ kind: 'pct', value: 10 })
  expect('discount' in buildQuoteRecord(form, ctx, breakdown)).toBe(false)
  expect('discount' in buildQuoteRecord({ ...form, discount: { kind: 'cents', value: 0 } }, ctx, breakdown)).toBe(false)
  expect(formFromQuote(buildQuoteRecord(form, ctx, breakdown)).discount).toBeNull()
})

test('preço mínimo das Config entra no cálculo do formulário', () => {
  const input = buildItemsCalcInput(form, { ...ctx, settings: { ...SEED_SETTINGS, minOrderCents: 99900 } })!
  expect(input.minOrderCents).toBe(99900)
  expect(calculateQuoteItems(input).finalPriceCents).toBe(99900)
})

test('com desconto, o campo antigo finalPriceCents leva o total já com desconto (apps antigos e projeto)', () => {
  const f: QuoteForm = { ...form, items: [{ ...item1, unitPriceCents: 5000 }], discount: { kind: 'cents', value: 1000 } }
  const rec = buildQuoteRecord(f, ctx, calc(f))
  expect(rec.finalPriceCents).toBe(4000)
  expect(duplicateQuote(rec).finalPriceCents).toBe(4000)
})
