import { describe, expect, test } from 'vitest'
import { CalcError, calculateQuote, type CalcInput } from './calculateQuote'

// Caso conferido à mão:
// filamento 100 g × R$120/kg = 1200 | energia 5 h × 0,15 kW × 90 = 67,5
// desgaste 5 × (300000/5000 + 50) = 550 | soma 1817,5 × 1,10 = 1999,25
// total 1999,25 + 200 = 2199,25 | sugerido 2199,25 × 1,6 = 3518,8
const base: CalcInput = {
  materials: [{ grams: 100, pricePerKgCents: 12000 }],
  printHours: 5,
  laborHours: 0,
  quantity: 1,
  packagingCents: 200,
  shippingCents: 0,
  printer: { powerW: 150, purchaseCents: 300000, lifeHours: 5000, maintenanceCentsPerHour: 50 },
  channel: { commissionPct: 0, fixedFeeCents: 0 },
  energyCentsPerKwh: 90,
  laborCentsPerHour: 2500,
  failureRatePct: 10,
  marginPct: 60,
}

describe('calculateQuote', () => {
  test('caso base, venda direta', () => {
    const b = calculateQuote(base)
    expect(b.filamentCents).toBe(1200)
    expect(b.energyCents).toBe(68)
    expect(b.wearCents).toBe(550)
    expect(b.laborCents).toBe(0)
    expect(b.unitCostCents).toBe(1999)
    expect(b.totalCostCents).toBe(2199)
    expect(b.suggestedPriceCents).toBe(3519)
    expect(b.finalPriceCents).toBe(3519)
    expect(b.commissionCents).toBe(0)
    expect(b.profitCents).toBe(1320)
    expect(b.effectiveMarginPct).toBeCloseTo(60.01, 2)
  })

  test('canal com comissão e taxa fixa mantém a margem', () => {
    const b = calculateQuote({ ...base, channel: { commissionPct: 14, fixedFeeCents: 675 } })
    // (3518,8 + 675) / 0,86 = 4876,51
    expect(b.suggestedPriceCents).toBe(4877)
    // 4877 × 0,14 + 675 = 1357,78
    expect(b.commissionCents).toBe(1358)
    expect(b.profitCents).toBe(1320)
  })

  test('multicolor soma os filamentos', () => {
    const b = calculateQuote({
      ...base,
      materials: [
        { grams: 50, pricePerKgCents: 12000 },
        { grams: 30, pricePerKgCents: 20000 },
      ],
    })
    expect(b.filamentCents).toBe(1200)
  })

  test('quantidade multiplica o custo unitário, não a embalagem', () => {
    const b = calculateQuote({ ...base, quantity: 3 })
    // 1999,25 × 3 + 200 = 6197,75
    expect(b.totalCostCents).toBe(6198)
  })

  test('mão de obra opcional entra no custo', () => {
    const b = calculateQuote({ ...base, laborHours: 0.5 })
    expect(b.laborCents).toBe(1250)
  })

  test('preço final manual recalcula o lucro', () => {
    const b = calculateQuote({ ...base, finalPriceCents: 5000 })
    expect(b.finalPriceCents).toBe(5000)
    expect(b.profitCents).toBe(2801)
  })

  test('comissão de 100% ou mais é inválida', () => {
    expect(() => calculateQuote({ ...base, channel: { commissionPct: 100, fixedFeeCents: 0 } })).toThrow(CalcError)
  })
})
