import { describe, expect, test } from 'vitest'
import { formatBRL, parseBRL, pricePerKgCents } from './money'

const norm = (s: string) => s.replace(/\s/g, ' ')

describe('formatBRL', () => {
  test('formata centavos em reais', () => {
    expect(norm(formatBRL(123456))).toBe('R$ 1.234,56')
    expect(norm(formatBRL(5))).toBe('R$ 0,05')
  })
})

describe('parseBRL', () => {
  test.each([
    ['12,50', 1250],
    ['1.234,56', 123456],
    ['12.5', 1250],
    ['R$ 7', 700],
    ['12.50', 1250],
    ['1.500', 150000],
    ['1.234', 123400],
    ['1.234.567', 123456700],
  ])('%s → %i', (input, cents) => expect(parseBRL(input)).toBe(cents))

  test('inválido vira null', () => {
    expect(parseBRL('abc')).toBeNull()
    expect(parseBRL('')).toBeNull()
  })
})

describe('pricePerKgCents', () => {
  test('converte preço do rolo para preço por kg', () => {
    expect(pricePerKgCents(12000, 1000)).toBe(12000)
    expect(pricePerKgCents(9000, 500)).toBe(18000)
  })
  test('peso zero retorna 0', () => expect(pricePerKgCents(100, 0)).toBe(0))
})
