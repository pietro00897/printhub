import { describe, expect, test } from 'vitest'
import { calculateQuote } from './calculateQuote'
import { calculateQuoteItems, type CalcItemsInput } from './calculateQuoteItems'

const printer = { powerW: 150, purchaseCents: 200000, lifeHours: 5000, maintenanceCentsPerHour: 50 }
const machine = (grams: number, hours: number) => ({ materials: [{ grams, pricePerKgCents: 10000 }], printHours: hours, printer, energyCentsPerKwh: 90 })
const base: Omit<CalcItemsInput, 'items'> = {
  packagingCents: 200, shippingCents: 0, channel: { commissionPct: 14, fixedFeeCents: 675 },
  laborCentsPerHour: 2500, failureRatePct: 10, marginPct: 60,
}

describe('calculateQuoteItems', () => {
  test('1 item: igual ao calculateQuote de hoje', () => {
    const r = calculateQuoteItems({ ...base, items: [{ id: 'a', quantity: 1, laborHours: 0, machine: machine(85, 4 + 20 / 60), unitPriceCents: null }] })
    const old = calculateQuote({ ...machine(85, 4 + 20 / 60), laborHours: 0, quantity: 1, packagingCents: 200, shippingCents: 0, channel: base.channel, laborCentsPerHour: 2500, failureRatePct: 10, marginPct: 60 })
    expect(r.finalPriceCents).toBe(old.finalPriceCents)
    expect(r.totalCostCents).toBe(old.totalCostCents)
    expect(r.profitCents).toBe(old.profitCents)
    expect(r.items[0].subtotalCents).toBe(old.finalPriceCents)
  })

  test('1 item com quantidade 3 e sem preço editado', () => {
    const r = calculateQuoteItems({ ...base, items: [{ id: 'a', quantity: 3, laborHours: 0, machine: machine(85, 4), unitPriceCents: null }] })
    const old = calculateQuote({ ...machine(85, 4), laborHours: 0, quantity: 3, packagingCents: 200, shippingCents: 0, channel: base.channel, laborCentsPerHour: 2500, failureRatePct: 10, marginPct: 60 })
    const [it] = r.items
    expect(it.unitPriceCents).toBe(Math.round(old.suggestedPriceCents / 3))
    // o preço sem edição é exatamente o sugerido (sem perder centavo na divisão por 3)
    expect(it.subtotalCents).toBe(r.suggestedPriceCents)
    expect(r.finalPriceCents).toBe(r.suggestedPriceCents)
    expect(Math.abs(r.finalPriceCents - old.finalPriceCents)).toBeLessThanOrEqual(2)
  })

  test('soma dos subtotais é o total e a divisão é proporcional ao custo', () => {
    const r = calculateQuoteItems({ ...base, items: [
      { id: 'a', quantity: 4, laborHours: 0, machine: machine(20, 1), unitPriceCents: null },
      { id: 'b', quantity: 1, laborHours: 0, machine: machine(120, 3), unitPriceCents: null },
    ] })
    expect(r.items.reduce((s, x) => s + x.subtotalCents, 0)).toBe(r.finalPriceCents)
    const [a, b] = r.items
    expect(a.subtotalCents / b.subtotalCents).toBeCloseTo(a.costCents / b.costCents, 1)
    expect(r.finalPriceCents).toBe(r.suggestedPriceCents) // sem preço editado, bate com o sugerido
    expect(r.filamentCents).toBe(Math.round(20 * 10 * 4 + 120 * 10)) // totais do pedido
  })

  test('preço editado de um item muda o total e o lucro', () => {
    const items = [
      { id: 'a', quantity: 2, laborHours: 0, machine: machine(20, 1), unitPriceCents: null },
      { id: 'b', quantity: 1, laborHours: 0, machine: machine(50, 2), unitPriceCents: null },
    ]
    const sug = calculateQuoteItems({ ...base, items })
    const ed = calculateQuoteItems({ ...base, items: [{ ...items[0], unitPriceCents: 5000 }, items[1]] })
    expect(ed.items[0].unitPriceCents).toBe(5000)
    expect(ed.items[0].subtotalCents).toBe(10000)
    expect(ed.finalPriceCents).toBe(10000 + sug.items[1].subtotalCents)
    expect(ed.profitCents).toBeGreaterThan(sug.profitCents)
  })

  test('total digitado com fração de centavo por unidade é respeitado', () => {
    for (const quantity of [3, 7]) {
      const r = calculateQuoteItems({ ...base, items: [{ id: 'a', quantity, laborHours: 0, machine: machine(85, 4), unitPriceCents: 10000 / quantity }] })
      expect(r.items[0].subtotalCents).toBe(10000)
      expect(r.finalPriceCents).toBe(10000)
    }
  })

  test('preço sem edição bate com o sugerido em qualquer quantidade', () => {
    for (const quantity of [1, 2, 3, 6, 7, 11]) {
      const r = calculateQuoteItems({ ...base, items: [{ id: 'a', quantity, laborHours: 0.3, machine: machine(43.31, 2.7), unitPriceCents: null }] })
      expect(r.finalPriceCents).toBe(r.suggestedPriceCents)
    }
  })

  test('custo zero divide igualmente', () => {
    const z = { materials: [], printHours: 0, printer, energyCentsPerKwh: 90 }
    const r = calculateQuoteItems({ ...base, packagingCents: 1000, channel: { commissionPct: 0, fixedFeeCents: 0 }, marginPct: 0, items: [
      { id: 'a', quantity: 1, laborHours: 0, machine: z, unitPriceCents: null },
      { id: 'b', quantity: 1, laborHours: 0, machine: z, unitPriceCents: null },
    ] })
    expect(r.items.map((x) => x.subtotalCents)).toEqual([500, 500])
  })

  test('comissão de 100% é erro', () => {
    expect(() => calculateQuoteItems({ ...base, channel: { commissionPct: 100, fixedFeeCents: 0 }, items: [] })).toThrow()
  })
})

describe('frete repassado sem margem', () => {
  const one = (shippingCents: number, channel = { commissionPct: 0, fixedFeeCents: 0 }) =>
    calculateQuoteItems({ ...base, shippingCents, channel, items: [{ id: 'a', quantity: 1, laborHours: 0, machine: machine(85, 4), unitPriceCents: null }] })

  test('venda direta: frete de R$ 20 soma exatos R$ 20 ao preço e não muda o lucro', () => {
    // Antes: (custo + 20) × 1,6, ou seja, os R$ 20 viravam R$ 32 no preço.
    const sem = one(0)
    const com = one(2000)
    expect(com.suggestedPriceCents - sem.suggestedPriceCents).toBe(2000)
    expect(com.profitCents).toBe(sem.profitCents)
    expect(com.totalCostCents - sem.totalCostCents).toBe(2000)
    expect(com.effectiveMarginPct).toBeCloseTo(60, 0)
  })

  test('com comissão, o frete só cobre a taxa sobre ele (sem margem)', () => {
    const ch = { commissionPct: 20, fixedFeeCents: 0 }
    const diff = one(2000, ch).suggestedPriceCents - one(0, ch).suggestedPriceCents
    expect(diff).toBe(2500) // 20 ÷ 0,8
    expect(Math.abs(one(2000, ch).profitCents - one(0, ch).profitCents)).toBeLessThanOrEqual(1)
  })
})

describe('taxa por unidade e faixas', () => {
  const shopee = {
    commissionPct: 14, fixedFeeCents: 2600, feePer: 'unit' as const,
    tiers: [
      { upToCents: 7999, commissionPct: 20, fixedFeeCents: 450 },
      { upToCents: 9999, commissionPct: 14, fixedFeeCents: 1600 },
      { upToCents: 19999, commissionPct: 14, fixedFeeCents: 2000 },
    ],
  }

  test('canal antigo (sem os campos novos) calcula como antes, taxa fixa uma vez no pedido', () => {
    const items = [{ id: 'a', quantity: 5, laborHours: 0, machine: machine(20, 1), unitPriceCents: null }]
    const r = calculateQuoteItems({ ...base, items })
    const expected = Math.round(((r.unitCostCents + 200) * 1.6 + 675) / 0.86)
    expect(Math.abs(r.suggestedPriceCents - expected)).toBeLessThanOrEqual(1)
    expect(r.commissionCents).toBe(Math.round(r.finalPriceCents * 0.14 + 675))
  })

  test('por unidade: a taxa fixa é cobrada em cada unidade e o lucro continua na margem', () => {
    const items = [{ id: 'a', quantity: 5, laborHours: 0, machine: machine(20, 1), unitPriceCents: null }]
    const r = calculateQuoteItems({ ...base, channel: { commissionPct: 14, fixedFeeCents: 675, feePer: 'unit' }, items })
    const unit = r.items[0].unitPriceCents
    expect(Number.isInteger(unit)).toBe(true)
    expect(r.finalPriceCents).toBe(unit * 5)
    expect(r.commissionCents).toBe(Math.round(5 * (unit * 0.14 + 675)))
    const target = (r.unitCostCents + 200) * 0.6
    expect(r.profitCents).toBeGreaterThanOrEqual(Math.round(target) - 1)
    expect(r.profitCents - target).toBeLessThan(5 * 1) // no máximo 1 centavo por unidade a mais (arredondado para cima)
  })

  test('faixas: o unitário sugerido cai na faixa que o gerou', () => {
    for (const grams of [10, 60, 150, 300, 900]) {
      const r = calculateQuoteItems({ ...base, packagingCents: 0, channel: shopee, items: [{ id: 'a', quantity: 2, laborHours: 0, machine: machine(grams, grams / 15), unitPriceCents: null }] })
      const unit = r.items[0].unitPriceCents
      const t = shopee.tiers.find((x) => unit <= x.upToCents) ?? { commissionPct: 14, fixedFeeCents: 2600 }
      expect(r.commissionCents).toBe(Math.round(2 * (unit * t.commissionPct / 100 + t.fixedFeeCents)))
      expect(r.profitCents).toBeGreaterThanOrEqual(Math.round(r.unitCostCents * 0.6) - 1)
    }
  })
})

describe('desconto', () => {
  const items = [
    { id: 'a', quantity: 2, laborHours: 0, machine: machine(20, 1), unitPriceCents: 1000 },
    { id: 'b', quantity: 1, laborHours: 0, machine: machine(50, 2), unitPriceCents: 3000 },
  ]
  test('10% sobre R$ 50: total R$ 45, preço sem desconto guardado e itens somando o total', () => {
    const r = calculateQuoteItems({ ...base, items, discount: { kind: 'pct', value: 10 } })
    expect(r.listPriceCents).toBe(5000)
    expect(r.discountCents).toBe(500)
    expect(r.finalPriceCents).toBe(4500)
    expect(r.items.reduce((s, x) => s + x.subtotalCents, 0)).toBe(4500)
    expect(r.items[0].listSubtotalCents).toBe(2000)
    expect(r.items[0].subtotalCents).toBe(1800)
    expect(r.items[0].listUnitPriceCents).toBe(1000)
    const sem = calculateQuoteItems({ ...base, items })
    expect(sem.discountCents).toBeUndefined()
    expect(sem.profitCents - r.profitCents).toBe(Math.round(500 * 0.86))
  })

  test('em R$ nunca passa do preço', () => {
    const r = calculateQuoteItems({ ...base, items, discount: { kind: 'cents', value: 999999 } })
    expect(r.finalPriceCents).toBe(0)
    expect(r.discountCents).toBe(5000)
    expect(r.profitCents).toBeLessThan(0)
  })

  test('desconto zero não muda nada', () => {
    const a = calculateQuoteItems({ ...base, items, discount: { kind: 'pct', value: 0 } })
    expect(a).toEqual(calculateQuoteItems({ ...base, items }))
  })
})

describe('preço mínimo por pedido', () => {
  const tiny = [{ id: 'a', quantity: 1, laborHours: 0, machine: machine(5, 0.2), unitPriceCents: null }]
  test('sugerido abaixo do mínimo sobe para o mínimo e avisa', () => {
    const r = calculateQuoteItems({ ...base, items: tiny, minOrderCents: 3000 })
    expect(r.suggestedPriceCents).toBe(3000)
    expect(r.finalPriceCents).toBe(3000)
    expect(r.minimumCents).toBe(3000)
  })
  test('sugerido acima do mínimo, ou mínimo zero, não muda', () => {
    const sem = calculateQuoteItems({ ...base, items: tiny })
    expect(calculateQuoteItems({ ...base, items: tiny, minOrderCents: 0 })).toEqual(sem)
    const r = calculateQuoteItems({ ...base, items: tiny, minOrderCents: 100 })
    expect(r.minimumCents).toBeUndefined()
    expect(r.suggestedPriceCents).toBe(sem.suggestedPriceCents)
  })
  test('com vários itens o mínimo é dividido e soma certo', () => {
    const r = calculateQuoteItems({ ...base, minOrderCents: 5001, items: [...tiny, { ...tiny[0], id: 'b', quantity: 3 }] })
    expect(r.items.reduce((s, x) => s + x.subtotalCents, 0)).toBe(5001)
  })
})
