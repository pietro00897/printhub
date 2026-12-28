import { describe, expect, test } from 'vitest'
import { centsPerGram, discountCents, listFromFinal, roundUpPrice } from './pricing'

describe('arredondar para cima', () => {
  test('Inteiro vai ao próximo real', () => {
    expect(roundUpPrice(2141, 'whole')).toBe(2200)
    expect(roundUpPrice(2200, 'whole')).toBe(2200)
    expect(roundUpPrice(2200.4, 'whole')).toBe(2300)
    expect(roundUpPrice(1, 'whole')).toBe(100)
  })
  test(',90 vai ao próximo X,90', () => {
    expect(roundUpPrice(2141, 'ninety')).toBe(2190)
    expect(roundUpPrice(2190, 'ninety')).toBe(2190)
    expect(roundUpPrice(2195, 'ninety')).toBe(2290)
    expect(roundUpPrice(2100, 'ninety')).toBe(2190)
  })
})

describe('desconto', () => {
  test('% e R$, sem passar do preço', () => {
    expect(discountCents(5000, { kind: 'pct', value: 10 })).toBe(500)
    expect(discountCents(5000, { kind: 'cents', value: 700 })).toBe(700)
    expect(discountCents(5000, { kind: 'cents', value: 9000 })).toBe(5000)
    expect(discountCents(5000, { kind: 'pct', value: 150 })).toBe(5000)
    expect(discountCents(5000, null)).toBe(0)
    expect(discountCents(5000, { kind: 'pct', value: -5 })).toBe(0)
  })
  test('preço final digitado volta ao preço sem desconto', () => {
    expect(listFromFinal(4500, { kind: 'pct', value: 10 })).toBe(5000)
    expect(listFromFinal(4300, { kind: 'cents', value: 700 })).toBe(5000)
    expect(listFromFinal(4500, null)).toBe(4500)
  })
})

test('R$ por grama', () => {
  expect(centsPerGram(3500, 100)).toBe(35)
  expect(centsPerGram(3500, 0)).toBeNull()
})
