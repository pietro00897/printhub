import { describe, expect, test } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { Project, Quote } from '../domain/types'
import type { QuoteContext } from '../quote/form'
import {
  buildProjectCalcInput,
  newPart,
  newProject,
  partFromParsed,
  partGrams,
  progress,
  unitsPrinted,
  withPartStatus,
  withUnitsPrinted,
  projectBreakdown,
  projectFromQuote,
  setProjectStatus,
} from './record'
import { TEST_PRINTERS } from '../test/fixtures'

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const NOW = '2026-10-14T10:00:00.000Z'

const filled = (): Project => {
  const p = newProject(ctx, NOW)
  return { ...p, name: 'Suporte', parts: [{ ...p.parts[0], printHours: 2, materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 40 }] }] }
}

const quote: Quote = {
  id: 'q1',
  createdAt: NOW,
  updatedAt: NOW,
  deleted: false,
  customer: 'Ana',
  description: 'Vaso',
  quantity: 3,
  channelId: SEED_CHANNELS[0].id,
  printerId: TEST_PRINTERS[0].id,
  printHours: 2.5,
  laborHours: 1,
  packagingCents: 200,
  shippingCents: 500,
  materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 40 }],
  overrides: { marginPct: 70 },
  finalPriceCents: null,
  status: 'approved',
  publicToken: 'tok',
  pdfUrl: null,
  snapshot: null,
}

describe('newPart / newProject', () => {
  test('peça nasce com os padrões', () => {
    const part = newPart(ctx)
    expect(part).toMatchObject({
      name: 'Peça 1',
      printerId: TEST_PRINTERS[0].id,
      printHours: 0,
      quantity: 1,
      reprints: 0,
      status: 'todo',
      fileIds: [],
      materials: [{ filamentId: SEED_FILAMENTS.find((f) => !f.archived)!.id, grams: 0 }],
    })
  })

  test('projeto nasce aprovado com uma peça', () => {
    const p = newProject(ctx, NOW)
    expect(p).toMatchObject({
      name: '',
      status: 'approved',
      channelId: SEED_CHANNELS[0].id,
      packagingCents: SEED_SETTINGS.packagingCents,
      files: [],
      snapshot: null,
      quoteId: null,
      createdAt: NOW,
      updatedAt: NOW,
      deleted: false,
    })
    expect(p.parts).toHaveLength(1)
  })
})

describe('projectFromQuote', () => {
  test('copia os campos do orçamento', () => {
    const p = projectFromQuote(quote, NOW)
    expect(p).toMatchObject({
      name: 'Vaso',
      customer: 'Ana',
      quoteId: 'q1',
      status: 'approved',
      channelId: quote.channelId,
      laborHours: 3, // 1h por unidade x 3
      packagingCents: 200,
      shippingCents: 500,
      overrides: { marginPct: 70 },
      finalPriceCents: null,
      snapshot: null,
    })
    expect(p.parts).toHaveLength(1)
    expect(p.parts[0]).toMatchObject({
      name: 'Vaso',
      printerId: quote.printerId,
      printHours: 2.5,
      quantity: 3,
      reprints: 0,
      status: 'todo',
      materials: quote.materials,
    })
  })

  test('sem descrição usa nomes padrão', () => {
    const p = projectFromQuote({ ...quote, description: '' }, NOW)
    expect(p.name).toBe('Projeto')
    expect(p.parts[0].name).toBe('Peça 1')
  })

  test('orçamento com 2 itens gera 2 peças e o preço é o total', () => {
    const mk = (id: string, name: string, quantity: number, laborHours: number) => ({ id, name, printerId: quote.printerId!, printHours: 1, laborHours, quantity, materials: [], unitPriceCents: null })
    const snapshot = { breakdown: { finalPriceCents: 12345 } } as Quote['snapshot']
    const multi = { ...quote, description: '', finalPriceCents: undefined, snapshot, items: [mk('a', 'Pé', 2, 0.5), mk('b', '', 4, 1)] } as Quote
    const p = projectFromQuote(multi, NOW)
    expect(p.name).toBe('Pé e mais 1 item')
    expect(p.finalPriceCents).toBe(12345)
    expect(p.laborHours).toBe(5)
    expect(p.parts.map((x) => [x.name, x.quantity])).toEqual([['Pé', 2], ['Peça 2', 4]])
    expect(p.parts.every((x) => x.reprints === 0 && x.status === 'todo' && x.fileIds.length === 0)).toBe(true)
  })

  test('2 itens sem nome nem descrição viram Peça 1 e Peça 2', () => {
    const mk = (id: string) => ({ id, name: '', printerId: quote.printerId!, printHours: 1, laborHours: 0, quantity: 1, materials: [], unitPriceCents: null })
    const p = projectFromQuote({ ...quote, description: '', items: [mk('a'), mk('b')] } as Quote, NOW)
    expect(p.parts.map((x) => x.name)).toEqual(['Peça 1', 'Peça 2'])
  })

  test('orçamento congelado traz o preço do snapshot', () => {
    const snapshot = { breakdown: { finalPriceCents: 9900 } } as Quote['snapshot']
    expect(projectFromQuote({ ...quote, snapshot }, NOW).finalPriceCents).toBe(9900)
    expect(projectFromQuote({ ...quote, snapshot, finalPriceCents: 8000 }, NOW).finalPriceCents).toBe(8000)
  })
})

describe('buildProjectCalcInput', () => {
  test('monta a entrada com cópias = quantidade + reimpressões', () => {
    const p = filled()
    p.parts[0].quantity = 2
    p.parts[0].reprints = 1
    const input = buildProjectCalcInput(p, ctx)!
    expect(input.parts[0].copies).toBe(3)
    expect(input.parts[0].machine.materials).toEqual([{ grams: 40, pricePerKgCents: 10000 }])
    expect(input.failureRatePct).toBe(SEED_SETTINGS.failureRatePct)
    expect(input.marginPct).toBe(SEED_SETTINGS.marginPct)
  })

  test('overrides vencem as configurações', () => {
    const input = buildProjectCalcInput({ ...filled(), overrides: { failureRatePct: 3, marginPct: 90 } }, ctx)!
    expect(input.failureRatePct).toBe(3)
    expect(input.marginPct).toBe(90)
  })

  test('canal inexistente dá null', () => {
    expect(buildProjectCalcInput({ ...filled(), channelId: 'x' }, ctx)).toBeNull()
  })

  test('impressora inexistente usa custo zero sem quebrar', () => {
    const p = filled()
    p.parts[0].printerId = 'x'
    const input = buildProjectCalcInput(p, ctx)!
    expect(input.parts[0].machine.printer).toEqual({ powerW: 0, purchaseCents: 0, lifeHours: 0, maintenanceCentsPerHour: 0 })
    expect(projectBreakdown(p, ctx)).not.toBeNull()
  })
})

describe('projectBreakdown / setProjectStatus', () => {
  test('calcula sem snapshot e dá null em CalcError', () => {
    expect(projectBreakdown(filled(), ctx)!.parts).toHaveLength(1)
    const bad = { ...ctx, channels: [{ ...SEED_CHANNELS[0], commissionPct: 100 }] }
    expect(projectBreakdown(filled(), bad)).toBeNull()
  })

  test('entregue grava snapshot que congela o preço do filamento', () => {
    const p = filled()
    const before = projectBreakdown(p, ctx)!
    const done = setProjectStatus(p, 'delivered', ctx)!
    expect(done.status).toBe('delivered')
    expect(done.snapshot?.breakdown).toEqual(before)
    expect(done.snapshot?.channelName).toBe(SEED_CHANNELS[0].name)
    expect(done.snapshot?.parts[0]).toMatchObject({
      partId: p.parts[0].id,
      printerName: TEST_PRINTERS[0].name,
      materials: [{ label: 'PLA Preto (Genérico)', grams: 40, pricePerKgCents: 10000 }],
    })
    expect(done.snapshot?.marginPct).toBe(SEED_SETTINGS.marginPct)

    const pricier = { ...ctx, filaments: ctx.filaments.map((f) => ({ ...f, pricePaidCents: f.pricePaidCents * 2 })) }
    expect(projectBreakdown(done, pricier)).toEqual(before)
    expect(projectBreakdown(p, pricier)).not.toEqual(before)
  })

  test('cancelado também congela', () => {
    expect(setProjectStatus(filled(), 'cancelled', ctx)!.snapshot).not.toBeNull()
  })

  test('voltar para pronto limpa o snapshot', () => {
    const done = setProjectStatus(filled(), 'delivered', ctx)!
    const back = setProjectStatus(done, 'ready', ctx)!
    expect(back.status).toBe('ready')
    expect(back.snapshot).toBeNull()
  })

  test('sem como calcular o snapshot, congelar devolve null', () => {
    const bad = { ...ctx, channels: [{ ...SEED_CHANNELS[0], commissionPct: 100 }] }
    expect(setProjectStatus(filled(), 'delivered', bad)).toBeNull()
    expect(setProjectStatus(filled(), 'printing', bad)).not.toBeNull()
  })

  test('status intermediário não grava snapshot', () => {
    expect(setProjectStatus(filled(), 'printing', ctx)!.snapshot).toBeNull()
  })
})

describe('partFromParsed', () => {
  test('aplica horas e dois materiais do fatiador', () => {
    const part = newPart(ctx)
    const next = partFromParsed(
      part,
      {
        hours: 3.5,
        printerModel: TEST_PRINTERS[0].name,
        materials: [
          { grams: 30, type: 'PLA' },
          { grams: 12, type: 'PETG' },
        ],
        warnings: [],
      },
      ctx,
    )
    expect(next.id).toBe(part.id)
    expect(next.printHours).toBe(3.5)
    expect(next.printerId).toBe(TEST_PRINTERS[0].id)
    expect(next.materials).toHaveLength(2)
    expect(next.materials.map((m) => m.grams)).toEqual([30, 12])
    expect(next.materials.every((m) => m.filamentId)).toBe(true)
  })

  test('sem dados no arquivo mantém a peça', () => {
    const part = { ...newPart(ctx), printHours: 2, materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 10 }] }
    const next = partFromParsed(part, { materials: [], warnings: [] }, ctx)
    expect(next.printHours).toBe(2)
    expect(next.materials).toEqual(part.materials)
    expect(next.printerId).toBe(part.printerId)
  })
})

describe('progress / partGrams', () => {
  test('conta unidades impressas, não linhas de peça', () => {
    const p = filled()
    p.parts = [
      { ...p.parts[0], quantity: 5, status: 'printed' },
      { ...p.parts[0], id: 'b', quantity: 20, status: 'printing', printedCount: 8 },
      { ...p.parts[0], id: 'c', quantity: 1, status: 'failed' },
    ]
    expect(progress(p)).toEqual({ printed: 13, total: 26 })
  })

  test('peça antiga sem contador: impressa vale todas, as outras 0; contador fora do limite é cortado', () => {
    const base = newPart(ctx)
    expect(unitsPrinted({ ...base, quantity: 4, status: 'printed' })).toBe(4)
    expect(unitsPrinted({ ...base, quantity: 4, status: 'todo' })).toBe(0)
    expect(unitsPrinted({ ...base, quantity: 4, status: 'printing', printedCount: 9 })).toBe(4)
    expect(unitsPrinted({ ...base, quantity: 4, status: 'printing', printedCount: -2 })).toBe(0)
  })

  test('contador e status andam juntos', () => {
    const base = { ...newPart(ctx), quantity: 3 }
    expect(withUnitsPrinted(base, 1)).toMatchObject({ status: 'printing', printedCount: 1 })
    expect(withUnitsPrinted(base, 3)).toMatchObject({ status: 'printed', printedCount: 3 })
    expect(withUnitsPrinted({ ...base, status: 'printed' }, 2)).toMatchObject({ status: 'printing', printedCount: 2 })
    expect(withUnitsPrinted({ ...base, status: 'printed' }, 0)).toMatchObject({ status: 'todo', printedCount: 0 })
    expect(withUnitsPrinted({ ...base, status: 'failed' }, 0)).toMatchObject({ status: 'failed', printedCount: 0 })
    expect(withPartStatus({ ...base, status: 'printing', printedCount: 2 }, 'printed').printedCount).toBe(3)
    expect(withPartStatus({ ...base, status: 'printed' }, 'todo').printedCount).toBe(0)
    expect(withPartStatus({ ...base, status: 'printed' }, 'failed').printedCount).toBe(2)
  })

  test('soma gramas por unidade', () => {
    const part = { ...newPart(ctx), materials: [{ filamentId: 'a', grams: 30 }, { filamentId: 'b', grams: 12.5 }] }
    expect(partGrams(part)).toBe(42.5)
  })
})
