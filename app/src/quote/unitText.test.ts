import { expect, test } from 'vitest'
import { unitPriceText } from './unitText'

const nb = (s: string) => s.replace(/\s/g, ' ')

test('divide certinho: sem ≈', () => {
  expect(nb(unitPriceText(10000, 4))).toBe('R$ 25,00')
})

test('não divide em centavos: mostra ≈', () => {
  expect(nb(unitPriceText(1913, 10))).toBe('≈ R$ 1,91')
  expect(nb(unitPriceText(10000, 3))).toBe('≈ R$ 33,33')
})
