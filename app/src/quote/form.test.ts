import { describe, expect, test } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { Filament, Quote } from '../domain/types'
import { applyParsedSlice, hasUnreadableTime, reestimate, withEstimateCleared, buildItemsCalcInput, emptyForm, emptyItem, formFromQuote, matchFilament, type QuoteContext } from './form'
import { TEST_PRINTERS } from '../test/fixtures'

const white: Filament = { ...SEED_FILAMENTS[0], id: 'white', colorName: 'Branco', colorHex: '#FFFFFF' }
const petgRed: Filament = { ...SEED_FILAMENTS[0], id: 'petg-red', type: 'PETG', colorName: 'Vermelho', colorHex: '#E01010', pricePaidCents: 15000 }
const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: [SEED_FILAMENTS[0], white, petgRed], settings: SEED_SETTINGS }

describe('emptyForm', () => {
  test('usa a primeira impressora, canal e filamento, e a embalagem padrão', () => {
    const f = emptyForm(ctx)
    expect(f.items).toHaveLength(1)
    expect(f.items[0].printerId).toBe(TEST_PRINTERS[0].id)
    expect(f.channelId).toBe(SEED_CHANNELS[0].id)
    expect(f.items[0].materials).toEqual([{ filamentId: SEED_FILAMENTS[0].id, grams: 0 }])
    expect(f.packagingCents).toBe(SEED_SETTINGS.packagingCents)
    expect(f.items[0].unitPriceCents).toBeNull()
  })

  test('sem histórico o canal é o de venda direta, mesmo fora da 1ª posição; depois, o último usado', () => {
    const sorted = [...SEED_CHANNELS].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    expect(emptyForm({ ...ctx, channels: sorted }).channelId).toBe('seed-channel-direct')
    localStorage.setItem('printhub:lastQuoteDefaults', JSON.stringify({ channelId: 'seed-channel-shopee', printerId: TEST_PRINTERS[1]?.id ?? TEST_PRINTERS[0].id }))
    try {
      const f = emptyForm({ ...ctx, channels: sorted })
      expect(f.channelId).toBe('seed-channel-shopee')
      expect(f.items[0].printerId).toBe(TEST_PRINTERS[1]?.id ?? TEST_PRINTERS[0].id)
    } finally {
      localStorage.removeItem('printhub:lastQuoteDefaults')
    }
  })
})

describe('buildItemsCalcInput', () => {
  test('junta formulário, impressora, canal, preço/kg e overrides', () => {
    const base = emptyForm(ctx)
    const form = { ...base, items: [{ ...base.items[0], hoursText: '5h', materials: [{ filamentId: 'petg-red', grams: 100 }] }], overrides: { marginPct: 80 } }
    const input = buildItemsCalcInput(form, ctx)!
    expect(input.items[0].machine.printHours).toBe(5)
    expect(input.items[0].machine.materials).toEqual([{ grams: 100, pricePerKgCents: 15000 }])
    expect(input.items[0].machine.printer.powerW).toBe(TEST_PRINTERS[0].powerW)
    expect(input.marginPct).toBe(80)
    expect(input.failureRatePct).toBe(SEED_SETTINGS.failureRatePct)
  })
  test('impressora inexistente em algum item retorna null', () => {
    const base = emptyForm(ctx)
    expect(buildItemsCalcInput({ ...base, items: [{ ...base.items[0], printerId: 'x' }] }, ctx)).toBeNull()
    expect(buildItemsCalcInput({ ...base, items: [base.items[0], { ...emptyItem(ctx), printerId: 'x' }] }, ctx)).toBeNull()
  })
  test('canal inexistente retorna null', () => {
    expect(buildItemsCalcInput({ ...emptyForm(ctx), channelId: 'x' }, ctx)).toBeNull()
  })
  test('monta um item por item do formulário', () => {
    const f = { ...emptyForm(ctx), items: [emptyItem(ctx), { ...emptyItem(ctx), quantity: 3, hoursText: '1h30' }] }
    const input = buildItemsCalcInput(f, ctx)!
    expect(input.items).toHaveLength(2)
    expect(input.items[1]).toMatchObject({ quantity: 3 })
    expect(input.items[1].machine.printHours).toBe(1.5)
  })
})

describe('matchFilament', () => {
  test('mesmo tipo e cor mais próxima', () => {
    expect(matchFilament({ type: 'PLA', colorHex: '#F8F8F8' }, ctx.filaments)?.id).toBe('white')
    expect(matchFilament({ type: 'petg', colorHex: '#000000' }, ctx.filaments)?.id).toBe('petg-red')
  })
  test('PLA+ casa PLA Plus', () => {
    const plus: Filament = { ...white, id: 'plus', type: 'PLA Plus' }
    expect(matchFilament({ type: 'PLA+', colorHex: '#FFFFFF' }, [petgRed, plus])?.id).toBe('plus')
  })
  test('tipo desconhecido cai para todos os filamentos', () => {
    expect(matchFilament({ type: 'ABS', colorHex: '#FFFFFF' }, ctx.filaments)?.id).toBe('white')
  })
})

describe('applyParsedSlice', () => {
  test('preenche tempo, materiais e impressora', () => {
    const f = emptyForm(ctx)
    const r = applyParsedSlice(f, f.items[0].id, {
      hours: 4 + 20 / 60,
      materials: [{ grams: 12.3, type: 'PLA', colorHex: '#FFFFFF' }, { grams: 4.5, type: 'PETG', colorHex: '#FF0000' }],
      printerModel: 'Elegoo Neptune 4 Pro',
      warnings: [],
    }, ctx)
    expect(r.form.items[0].hoursText).toBe('4h20')
    expect(r.form.items[0].materials).toEqual([{ filamentId: 'white', grams: 12.3 }, { filamentId: 'petg-red', grams: 4.5 }])
    expect(r.form.items[0].printerId).toBe('seed-printer-n4pro')
    expect(r.missing).toEqual([])
  })
  test('marca o que faltou e mantém o que havia', () => {
    const base = emptyForm(ctx)
    const start = { ...base, items: [{ ...base.items[0], hoursText: '1h' }] }
    const r = applyParsedSlice(start, start.items[0].id, { materials: [], warnings: ['hours-not-found', 'grams-not-found'] }, ctx)
    expect(r.form.items[0].hoursText).toBe('1h')
    expect(r.missing).toEqual(['printerId', 'hoursText', 'materials'])
  })
  test('só preenche o item indicado', () => {
    const f = { ...emptyForm(ctx), items: [emptyItem(ctx), emptyItem(ctx)] }
    const { form } = applyParsedSlice(f, f.items[1].id, { hours: 2, materials: [{ grams: 30 }], warnings: [] }, ctx)
    expect(form.items[0].hoursText).toBe('')
    expect(form.items[1].hoursText).toBe('2h00')
  })
})

const legacyQuote = {
  id: 'q1', customer: 'Ana', description: 'Vaso', quantity: 2, channelId: 'c', printerId: 'p', printHours: 4 + 20 / 60,
  laborHours: 0, packagingCents: 200, shippingCents: 0, materials: [{ filamentId: 'f', grams: 10 }], overrides: {},
  finalPriceCents: null, status: 'draft', publicToken: 't', pdfUrl: null, snapshot: null, createdAt: '', updatedAt: '', deleted: false,
} satisfies Quote

describe('formFromQuote', () => {
  test('de um orçamento antigo vira 1 item', () => {
    const f = formFromQuote(legacyQuote)
    expect(f).toMatchObject({ id: 'q1', customer: 'Ana' })
    expect(f.items).toHaveLength(1)
    expect(f.items[0]).toMatchObject({ printerId: 'p', quantity: 2, hoursText: '4h20' })
  })
  test('mantém todos os itens de um orçamento novo', () => {
    const items = [
      { id: 'a', name: 'A', printerId: 'p', printHours: 1, laborHours: 0, quantity: 1, materials: [], unitPriceCents: null },
      { id: 'b', name: 'B', printerId: 'p', printHours: 2, laborHours: 0, quantity: 3, materials: [], unitPriceCents: 500 },
    ]
    const { quantity: _q, printerId: _p, printHours: _h, laborHours: _l, materials: _m, finalPriceCents: _f, ...base } = legacyQuote
    void [_q, _p, _h, _l, _m, _f]
    const f = formFromQuote({ ...base, items })
    expect(f.items.map((i) => i.id)).toEqual(['a', 'b'])
    expect(f.items[1]).toMatchObject({ quantity: 3, hoursText: '2h00', unitPriceCents: 500 })
  })
})

test('emptyForm e emptyItem começam sem imagem, showImages e pdfStyle', () => {
  const f = emptyForm(ctx)
  expect(f.items[0].image).toBeNull()
  expect(f.showImages).toBeNull()
  expect(f.pdfStyle).toBeNull()
})

test('formFromQuote traz imagem, showImages e pdfStyle', () => {
  const image = { dataUrl: 'data:image/jpeg;base64,AAA', source: 'model' as const }
  const item = { id: 'i1', name: 'A', printerId: 'p', printHours: 1, laborHours: 0, quantity: 1, materials: [], unitPriceCents: null }
  const q = { ...baseQuote(), items: [{ ...item, image }], showImages: false, pdfStyle: 'vitrine' } as Quote
  const f = formFromQuote(q)
  expect(f.items[0].image).toEqual(image)
  expect(f.showImages).toBe(false)
  expect(f.pdfStyle).toBe('vitrine')
  const plain = formFromQuote({ ...baseQuote(), items: [item] } as Quote)
  expect(plain.items[0].image).toBeNull()
  expect(plain.showImages).toBeNull()
  expect(plain.pdfStyle).toBeNull()
})

function baseQuote() {
  return { id: 'q', updatedAt: '', deleted: false, customer: '', description: '', channelId: 'c', packagingCents: 0, shippingCents: 0, overrides: {}, status: 'draft', publicToken: 't', pdfUrl: null, snapshot: null, createdAt: '' }
}

test('estimated nasce falso e volta do orçamento gravado', () => {
  expect(emptyItem(ctx).estimated).toBe(false)
  const q = {
    id: 'q1', customer: '', description: '', channelId: 'c', packagingCents: 0, shippingCents: 0, overrides: {},
    items: [{ id: 'i1', name: 'A', printerId: 'p', printHours: 1, laborHours: 0, quantity: 1, materials: [], unitPriceCents: null, estimated: true }],
    status: 'draft', publicToken: 't', pdfUrl: null, createdAt: '', updatedAt: '', deleted: false, snapshot: null,
  } as unknown as Quote
  expect(formFromQuote(q).items[0].estimated).toBe(true)
})

test('editar tempo ou gramas de item estimado tira o selo; trocar o filamento não', () => {
  const item = { ...emptyItem(ctx), estimated: true, hoursText: '1h', materials: [{ filamentId: 'f', grams: 10 }] }
  expect(withEstimateCleared(item, { hoursText: '2h' }).estimated).toBe(false)
  expect(withEstimateCleared(item, { materials: [{ filamentId: 'f', grams: 11 }] }).estimated).toBe(false)
  expect(withEstimateCleared(item, { materials: [{ filamentId: 'outro', grams: 10 }] }).estimated).toBeUndefined()
  expect(withEstimateCleared(item, { name: 'x' })).toEqual({ name: 'x' })
  expect(withEstimateCleared({ ...item, estimated: false }, { hoursText: '2h' })).toEqual({ hoursText: '2h' })
})

test('aplicar o fatiamento do agente tira o selo', () => {
  const base = emptyForm(ctx)
  const form = { ...base, items: [{ ...base.items[0], estimated: true }] }
  const { form: next } = applyParsedSlice(form, form.items[0].id, { hours: 3, materials: [{ grams: 42 }], warnings: [] }, ctx)
  expect(next.items[0].estimated).toBe(false)
})

describe('reestimate', () => {
  const slow = { ...TEST_PRINTERS[0], id: 'slow', gramsPerHour: 10 }
  const fast = { ...TEST_PRINTERS[1], id: 'fast', gramsPerHour: 30 }
  const bare = { ...TEST_PRINTERS[1], id: 'bare' }
  const c: QuoteContext = { ...ctx, printers: [slow, fast, bare] }
  const pla = SEED_FILAMENTS[0].id
  const est = { ...emptyItem(c), printerId: 'slow', estimated: true, hoursText: '6h00', materials: [{ filamentId: pla, grams: 60 }] }

  test('trocar a impressora recalcula o tempo pelo g/h da nova', () => {
    expect(reestimate(est, { printerId: 'fast' }, c)).toEqual({ printerId: 'fast', hoursText: '2h00' })
  })

  test('impressora sem g/h usa o padrão de 15', () => {
    expect(reestimate(est, { printerId: 'bare' }, c).hoursText).toBe('4h00')
  })

  test('PLA para PETG escala os gramas pela densidade e recalcula o tempo', () => {
    const out = reestimate(est, { materials: [{ filamentId: 'petg-red', grams: 60 }] }, c)
    expect(out.materials).toEqual([{ filamentId: 'petg-red', grams: 61 }]) // 60 × 1,27 / 1,24
    expect(out.hoursText).toBe('6h06') // 61 / 10
    expect(out.estimated).toBeUndefined()
  })

  test('filamento e impressora juntos usam o filamento novo e a impressora nova', () => {
    const out = reestimate(est, { printerId: 'fast', materials: [{ filamentId: 'petg-red', grams: 60 }] }, c)
    expect(out.materials?.[0].grams).toBe(61)
    expect(out.hoursText).toBe('2h02')
  })

  test('item não estimado não muda com nenhuma das trocas', () => {
    const fixed = { ...est, estimated: false }
    expect(reestimate(fixed, { printerId: 'fast' }, c)).toEqual({ printerId: 'fast' })
    const mat = [{ filamentId: 'petg-red', grams: 60 }]
    expect(reestimate(fixed, { materials: mat }, c)).toEqual({ materials: mat })
  })

  test('mudar horas ou gramas tira o selo sem recalcular', () => {
    expect(reestimate(est, { hoursText: '3h00' }, c)).toEqual({ hoursText: '3h00', estimated: false })
    const out = reestimate(est, { printerId: 'fast', hoursText: '3h00' }, c)
    expect(out).toEqual({ printerId: 'fast', hoursText: '3h00', estimated: false })
  })

  test('outros campos passam sem recalcular', () => {
    expect(reestimate(est, { name: 'x' }, c)).toEqual({ name: 'x' })
  })

  test('mesa mista: a parte exata não escala e fica fora da conta de g/h', () => {
    const mixed = { ...est, hoursText: '5h00', materials: [{ filamentId: pla, grams: 100 }] } // 40 g exatos em 2h + 60 g estimados
    const exact = { hours: 2, materials: [{ filamentId: pla, grams: 40 }] }
    const filament = reestimate(mixed, { materials: [{ filamentId: 'petg-red', grams: 100 }] }, c, exact)
    expect(filament.materials).toEqual([{ filamentId: 'petg-red', grams: 101 }]) // 40 + round(60 × 1,27 / 1,24)
    expect(filament.hoursText).toBe('8h06') // 2h + 61 g / 10
    expect(reestimate(mixed, { printerId: 'fast' }, c, exact).hoursText).toBe('4h00') // 2h + 60 / 30
  })
})

test('tempo que não dá pra ler barra o salvar; vazio ou válido não', () => {
  const items = (hoursText: string) => ({ items: [{ hoursText }] }) as unknown as Parameters<typeof hasUnreadableTime>[0]
  expect(hasUnreadableTime(items('abc'))).toBe(true)
  expect(hasUnreadableTime(items('4h75'))).toBe(true)
  expect(hasUnreadableTime(items('4h30'))).toBe(false)
  expect(hasUnreadableTime(items(''))).toBe(false)
})
