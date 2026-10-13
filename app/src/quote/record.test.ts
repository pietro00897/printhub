import { expect, test } from 'vitest'
import { calculateQuote } from '../calc/calculateQuote'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_PRINTERS, SEED_SETTINGS } from '../db/seeds'
import { buildCalcInput, emptyForm, type QuoteContext } from './form'
import { buildQuoteRecord, duplicateQuote } from './record'

const ctx: QuoteContext = { printers: SEED_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const form = { ...emptyForm(ctx), customer: 'Ana', description: 'Vaso', hoursText: '2h', materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 40 }] }
const breakdown = calculateQuote(buildCalcInput(form, ctx)!)

test('novo orçamento nasce rascunho com snapshot e token', () => {
  const q = buildQuoteRecord(form, ctx, breakdown, undefined, '2026-10-13T10:00:00.000Z')
  expect(q.status).toBe('draft')
  expect(q.printHours).toBe(2)
  expect(q.publicToken).toMatch(/^[0-9a-f]{32}$/)
  expect(q.createdAt).toBe('2026-10-13T10:00:00.000Z')
  expect(q.snapshot?.breakdown).toEqual(breakdown)
  expect(q.snapshot?.printerName).toBe(SEED_PRINTERS[0].name)
  expect(q.snapshot?.materials).toEqual([{ label: 'PLA Preto (Genérico)', grams: 40, pricePerKgCents: 10000 }])
  expect(q.snapshot?.marginPct).toBe(SEED_SETTINGS.marginPct)
})

test('regravar sem mudar o que vai no PDF mantém id, token, data de criação e o PDF', () => {
  const first = { ...buildQuoteRecord(form, ctx, breakdown, undefined, '2026-10-13T10:00:00.000Z'), pdfUrl: 'https://x.pdf' }
  const again = buildQuoteRecord({ ...form, id: first.id, laborHours: 0 }, ctx, breakdown, first, '2026-10-13T11:00:00.000Z')
  expect(again.id).toBe(first.id)
  expect(again.publicToken).toBe(first.publicToken)
  expect(again.createdAt).toBe(first.createdAt)
  expect(again.pdfUrl).toBe('https://x.pdf')
})

test('mudar cliente, descrição, quantidade ou preço final invalida o PDF', () => {
  const first = { ...buildQuoteRecord(form, ctx, breakdown), pdfUrl: 'https://x.pdf' }
  const priced = { ...breakdown, finalPriceCents: breakdown.finalPriceCents + 100 }
  expect(buildQuoteRecord({ ...form, customer: 'Bia' }, ctx, breakdown, first).pdfUrl).toBeNull()
  expect(buildQuoteRecord({ ...form, description: 'Copo' }, ctx, breakdown, first).pdfUrl).toBeNull()
  expect(buildQuoteRecord({ ...form, quantity: form.quantity + 1 }, ctx, breakdown, first).pdfUrl).toBeNull()
  expect(buildQuoteRecord(form, ctx, priced, first).pdfUrl).toBeNull()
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
