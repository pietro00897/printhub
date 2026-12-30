import { expect, test } from 'vitest'
import { calculateQuote, type CalcInput } from './calculateQuote'
import { findWarnings } from './warnings'

const ok: CalcInput = {
  materials: [{ grams: 100, pricePerKgCents: 12000 }],
  printHours: 5, laborHours: 0, quantity: 1, packagingCents: 0, shippingCents: 0,
  printer: { powerW: 150, purchaseCents: 300000, lifeHours: 5000, maintenanceCentsPerHour: 50 },
  channel: { commissionPct: 0, fixedFeeCents: 0 },
  energyCentsPerKwh: 90, laborCentsPerHour: 0, failureRatePct: 10, marginPct: 60,
}
const warn = (i: CalcInput) => findWarnings(i, calculateQuote(i))

test('entrada normal não gera avisos', () => expect(warn(ok)).toEqual([]))
test('sem materiais', () => expect(warn({ ...ok, materials: [] })).toContain('no-materials'))
test('gramas zero', () => expect(warn({ ...ok, materials: [{ grams: 0, pricePerKgCents: 12000 }] })).toContain('zero-grams'))
test('preço do filamento zero', () => expect(warn({ ...ok, materials: [{ grams: 10, pricePerKgCents: 0 }] })).toContain('zero-filament-price'))
test('tempo zero', () => expect(warn({ ...ok, printHours: 0 })).toContain('zero-hours'))
test('impressão longa', () => expect(warn({ ...ok, printHours: 201 })).toContain('long-print'))
test('prejuízo', () => expect(warn({ ...ok, finalPriceCents: 100 })).toContain('negative-margin'))
test('prejuízo por causa do desconto tem aviso próprio', () => {
  const b = { ...calculateQuote({ ...ok, finalPriceCents: 100 }), discountCents: 500 }
  expect(findWarnings(ok, b)).toContain('discount-loss')
  expect(findWarnings(ok, b)).not.toContain('negative-margin')
})
