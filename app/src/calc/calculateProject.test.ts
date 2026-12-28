import { describe, expect, test } from 'vitest'
import { CalcError } from './calculateQuote'
import { calculateProject, type ProjectCalcInput } from './calculateProject'

// Caso conferido à mão:
// A: filamento 1000 | energia 2 × 0,3 × 100 = 60 | desgaste 2 × (100 + 10) = 220
//    (1280 × 1,1) × 2 cópias = 2816
// B: filamento 1000 | energia 10 | desgaste 0 → 1010 × 1,1 = 1111
// mão de obra 1 × 2000 × 1,1 = 2200 | total 2816 + 1111 + 2200 + 300 = 6427
// sugerido 6427 × 1,5 / 0,9 = 10711,67
const base: ProjectCalcInput = {
  parts: [
    {
      id: 'a',
      copies: 2,
      machine: {
        materials: [{ grams: 100, pricePerKgCents: 10000 }],
        printHours: 2,
        printer: { powerW: 300, purchaseCents: 300000, lifeHours: 3000, maintenanceCentsPerHour: 10 },
        energyCentsPerKwh: 100,
      },
    },
    {
      id: 'b',
      copies: 1,
      machine: {
        materials: [{ grams: 50, pricePerKgCents: 20000 }],
        printHours: 1,
        printer: { powerW: 100, purchaseCents: 0, lifeHours: 0, maintenanceCentsPerHour: 0 },
        energyCentsPerKwh: 100,
      },
    },
  ],
  laborHours: 1,
  laborCentsPerHour: 2000,
  packagingCents: 300,
  shippingCents: 0,
  channel: { commissionPct: 10, fixedFeeCents: 0 },
  failureRatePct: 10,
  marginPct: 50,
}

describe('calculateProject', () => {
  test('caso conferido à mão', () => {
    const b = calculateProject(base)
    expect(b.parts[0]).toEqual({ partId: 'a', filamentCents: 1000, energyCents: 60, wearCents: 220, costCents: 2816 })
    expect(b.parts[1]).toEqual({ partId: 'b', filamentCents: 1000, energyCents: 10, wearCents: 0, costCents: 1111 })
    expect(b.laborCents).toBe(2200)
    expect(b.totalCostCents).toBe(6427)
    expect(b.suggestedPriceCents).toBe(10712)
    expect(b.finalPriceCents).toBe(10712)
    expect(b.commissionCents).toBe(1071)
    expect(b.profitCents).toBe(3214)
    expect(b.effectiveMarginPct).toBeCloseTo(50, 1)
  })

  test('preço final informado muda o lucro', () => {
    const b = calculateProject({ ...base, finalPriceCents: 12000 })
    expect(b.finalPriceCents).toBe(12000)
    expect(b.commissionCents).toBe(1200)
    // 12000 - 6427 - 1200
    expect(b.profitCents).toBe(4373)
  })

  test('reprints somam uma cópia a mais', () => {
    const parts = [base.parts[0], { ...base.parts[1], copies: 2 }]
    const b = calculateProject({ ...base, parts })
    expect(b.parts[1].costCents).toBe(2222)
    expect(b.parts[1].filamentCents).toBe(1000)
  })

  test('comissão de 100% lança CalcError', () => {
    expect(() => calculateProject({ ...base, channel: { commissionPct: 100, fixedFeeCents: 0 } })).toThrow(CalcError)
  })

  test('projeto sem peças soma mão de obra, embalagem e frete', () => {
    const b = calculateProject({ ...base, parts: [], shippingCents: 500 })
    expect(b.parts).toEqual([])
    expect(b.totalCostCents).toBe(2200 + 300 + 500)
  })

  test('frete repassado sem margem: R$ 5 de frete somam R$ 5 ao sugerido (canal sem comissão)', () => {
    const ch = { commissionPct: 0, fixedFeeCents: 0 }
    const sem = calculateProject({ ...base, channel: ch })
    const com = calculateProject({ ...base, channel: ch, shippingCents: 500 })
    expect(com.suggestedPriceCents - sem.suggestedPriceCents).toBe(500)
    expect(com.profitCents).toBe(sem.profitCents)
  })

  test('taxa fixa por unidade conta as peças pedidas', () => {
    const order = calculateProject({ ...base, channel: { commissionPct: 0, fixedFeeCents: 100 } })
    const unit = calculateProject({ ...base, channel: { commissionPct: 0, fixedFeeCents: 100, feePer: 'unit' }, parts: base.parts.map((p) => ({ ...p, quantity: 2 })) })
    expect(unit.commissionCents).toBe(100 * 2 * base.parts.length)
    expect(order.commissionCents).toBe(100)
  })
})

describe('FT10: desperdício da peça', () => {
  test('wasteCents soma ao custo da peça sem taxa de falha nem cópias', () => {
    const before = calculateProject(base)
    const waste = calculateProject({ ...base, parts: base.parts.map((p) => (p.id === 'a' ? { ...p, wasteCents: 500 } : p)) })
    expect(waste.parts[0].costCents - before.parts[0].costCents).toBe(500)
    expect(waste.parts[1].costCents).toBe(before.parts[1].costCents)
    expect(waste.totalCostCents - before.totalCostCents).toBe(500)
  })
})
