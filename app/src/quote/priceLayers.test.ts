import { expect, test } from 'vitest'
import type { CalcBreakdown } from '../domain/types'
import { calculateQuoteItems } from '../calc/calculateQuoteItems'
import { priceLayers } from './priceLayers'

const base: CalcBreakdown = {
  filamentCents: 850,
  energyCents: 58,
  wearCents: 390,
  laborCents: 0,
  unitCostCents: 1428,
  totalCostCents: 1628,
  suggestedPriceCents: 3814,
  finalPriceCents: 3814,
  commissionCents: 1209,
  profitCents: 977,
  effectiveMarginPct: 60,
}

test('camadas de baixo para cima somam exatamente o preço final', () => {
  const layers = priceLayers(base, { quantity: 1, extrasCents: 200 })
  expect(layers.map((l) => [l.label, l.cents])).toEqual([
    ['Filamento', 850],
    ['Energia', 58],
    ['Desgaste', 390],
    ['Falhas', 130],
    ['Embalagem e frete', 200],
    ['Taxas do canal', 1209],
    ['Lucro', 977],
  ])
  expect(layers.reduce((s, l) => s + l.cents, 0)).toBe(base.finalPriceCents)
})

test('multiplica os custos por peça pela quantidade e omite camadas zeradas', () => {
  const b = { ...base, laborCents: 100, totalCostCents: 1408 * 3 * 1.1 + 0, commissionCents: 0, profitCents: 500 }
  b.totalCostCents = Math.round((850 + 58 + 390 + 100) * 3 * 1.1)
  b.finalPriceCents = b.totalCostCents + 500
  const layers = priceLayers(b, { quantity: 3, extrasCents: 0 })
  expect(layers.map((l) => l.label)).toEqual(['Filamento', 'Energia', 'Desgaste', 'Mão de obra', 'Falhas', 'Lucro'])
  expect(layers[0].cents).toBe(2550)
  expect(layers.reduce((s, l) => s + l.cents, 0)).toBe(b.finalPriceCents)
})

test('prejuízo vira camada negativa marcada, sem entrar na pilha', () => {
  const b = { ...base, finalPriceCents: 2000, commissionCents: 600, profitCents: -228 }
  const layers = priceLayers(b, { quantity: 1, extrasCents: 200 })
  const lucro = layers.find((l) => l.kind === 'profit')!
  expect(lucro.label).toBe('Prejuízo')
  expect(lucro.cents).toBe(-228)
})

test('breakdown de itens (totais do pedido) usa quantity 1 e soma o total final', () => {
  const printer = { powerW: 150, purchaseCents: 200000, lifeHours: 5000, maintenanceCentsPerHour: 50 }
  const machine = (grams: number, hours: number) => ({ materials: [{ grams, pricePerKgCents: 10000 }], printHours: hours, printer, energyCentsPerKwh: 90 })
  const b = calculateQuoteItems({
    items: [
      { id: 'a', quantity: 2, laborHours: 0, machine: machine(20, 1), unitPriceCents: null },
      { id: 'b', quantity: 1, laborHours: 0, machine: machine(120, 3), unitPriceCents: null },
    ],
    packagingCents: 200, shippingCents: 0, channel: { commissionPct: 14, fixedFeeCents: 675 },
    laborCentsPerHour: 2500, failureRatePct: 10, marginPct: 60,
  })
  const layers = priceLayers(b, { quantity: 1, extrasCents: 200 })
  expect(layers.reduce((s, l) => s + (l.cents > 0 ? l.cents : 0), 0)).toBe(b.finalPriceCents)
})
