import { describe, expect, test } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_PRINTERS, SEED_SETTINGS } from '../db/seeds'
import type { Filament, Quote } from '../domain/types'
import { applyParsedSlice, buildCalcInput, emptyForm, formFromQuote, matchFilament, type QuoteContext } from './form'

const white: Filament = { ...SEED_FILAMENTS[0], id: 'white', colorName: 'Branco', colorHex: '#FFFFFF' }
const petgRed: Filament = { ...SEED_FILAMENTS[0], id: 'petg-red', type: 'PETG', colorName: 'Vermelho', colorHex: '#E01010', pricePaidCents: 15000 }
const ctx: QuoteContext = { printers: SEED_PRINTERS, channels: SEED_CHANNELS, filaments: [SEED_FILAMENTS[0], white, petgRed], settings: SEED_SETTINGS }

describe('emptyForm', () => {
  test('usa a primeira impressora, canal e filamento, e a embalagem padrão', () => {
    const f = emptyForm(ctx)
    expect(f.printerId).toBe(SEED_PRINTERS[0].id)
    expect(f.channelId).toBe(SEED_CHANNELS[0].id)
    expect(f.materials).toEqual([{ filamentId: SEED_FILAMENTS[0].id, grams: 0 }])
    expect(f.packagingCents).toBe(SEED_SETTINGS.packagingCents)
    expect(f.finalPriceCents).toBeNull()
  })
})

describe('buildCalcInput', () => {
  test('junta formulário, impressora, canal, preço/kg e overrides', () => {
    const form = { ...emptyForm(ctx), hoursText: '5h', materials: [{ filamentId: 'petg-red', grams: 100 }], overrides: { marginPct: 80 } }
    const input = buildCalcInput(form, ctx)!
    expect(input.printHours).toBe(5)
    expect(input.materials).toEqual([{ grams: 100, pricePerKgCents: 15000 }])
    expect(input.printer.powerW).toBe(SEED_PRINTERS[0].powerW)
    expect(input.marginPct).toBe(80)
    expect(input.failureRatePct).toBe(SEED_SETTINGS.failureRatePct)
  })
  test('sem impressora válida retorna null', () => {
    expect(buildCalcInput({ ...emptyForm(ctx), printerId: 'x' }, ctx)).toBeNull()
  })
})

describe('matchFilament', () => {
  test('mesmo tipo e cor mais próxima', () => {
    expect(matchFilament({ type: 'PLA', colorHex: '#F8F8F8' }, ctx.filaments)?.id).toBe('white')
    expect(matchFilament({ type: 'petg', colorHex: '#000000' }, ctx.filaments)?.id).toBe('petg-red')
  })
  test('tipo desconhecido cai para todos os filamentos', () => {
    expect(matchFilament({ type: 'ABS', colorHex: '#FFFFFF' }, ctx.filaments)?.id).toBe('white')
  })
})

describe('applyParsedSlice', () => {
  test('preenche tempo, materiais e impressora', () => {
    const r = applyParsedSlice(emptyForm(ctx), {
      hours: 4 + 20 / 60,
      materials: [{ grams: 12.3, type: 'PLA', colorHex: '#FFFFFF' }, { grams: 4.5, type: 'PETG', colorHex: '#FF0000' }],
      printerModel: 'Elegoo Neptune 4 Pro',
      warnings: [],
    }, ctx)
    expect(r.form.hoursText).toBe('4h20')
    expect(r.form.materials).toEqual([{ filamentId: 'white', grams: 12.3 }, { filamentId: 'petg-red', grams: 4.5 }])
    expect(r.form.printerId).toBe('seed-printer-n4pro')
    expect(r.missing).toEqual([])
  })
  test('marca o que faltou e mantém o que havia', () => {
    const start = { ...emptyForm(ctx), hoursText: '1h' }
    const r = applyParsedSlice(start, { materials: [], warnings: ['hours-not-found', 'grams-not-found'] }, ctx)
    expect(r.form.hoursText).toBe('1h')
    expect(r.missing).toEqual(['printerId', 'hoursText', 'materials'])
  })
})

test('formFromQuote volta ao formulário', () => {
  const q = {
    id: 'q1', customer: 'Ana', description: 'Vaso', quantity: 2, channelId: 'c', printerId: 'p', printHours: 1.5,
    laborHours: 0, packagingCents: 200, shippingCents: 0, materials: [{ filamentId: 'f', grams: 10 }], overrides: {},
    finalPriceCents: null, status: 'draft', publicToken: 't', pdfUrl: null, snapshot: null, createdAt: '', updatedAt: '', deleted: false,
  } satisfies Quote
  expect(formFromQuote(q)).toMatchObject({ id: 'q1', customer: 'Ana', hoursText: '1h30', quantity: 2 })
})
