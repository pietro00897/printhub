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
