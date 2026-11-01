import { expect, test } from 'vitest'
import { DEFAULT_FILL_PERCENT, DEFAULT_GRAMS_PER_HOUR, densityFor, estimateFromVolume, fillPercentOf, gramsPerHourOf } from './estimate'

test('densidade por tipo, com prefixo e sem diferenciar maiúsculas', () => {
  expect(densityFor('PLA')).toBe(1.24)
  expect(densityFor('pla+')).toBe(1.24)
  expect(densityFor('PLA Silk')).toBe(1.24)
  expect(densityFor('PETG')).toBe(1.27)
  expect(densityFor('ABS')).toBe(1.04)
  expect(densityFor('ASA')).toBe(1.07)
  expect(densityFor('TPU 95A')).toBe(1.21)
  expect(densityFor('Nylon')).toBe(1.24)
  expect(densityFor(undefined)).toBe(1.24)
})

test('gramas e horas com os padrões, arredondando para 1 g', () => {
  const r = estimateFromVolume({ volumeCm3: 8, density: 1.24, fillPercent: DEFAULT_FILL_PERCENT, gramsPerHour: DEFAULT_GRAMS_PER_HOUR })
  expect(r.grams).toBe(4)
  expect(r.hours).toBeCloseTo(4 / 15, 6)
  const big = estimateFromVolume({ volumeCm3: 1000, density: 1.24, fillPercent: 40, gramsPerHour: 15 })
  expect(big.grams).toBe(496)
  expect(big.hours).toBeCloseTo(496 / 15, 6)
})

test('padrões quando o campo está ausente ou inválido', () => {
  expect(fillPercentOf({})).toBe(40)
  expect(fillPercentOf({ estimateFillPercent: 55 })).toBe(55)
  expect(gramsPerHourOf(undefined)).toBe(15)
  expect(gramsPerHourOf({})).toBe(15)
  expect(gramsPerHourOf({ gramsPerHour: 0 })).toBe(15)
  expect(gramsPerHourOf({ gramsPerHour: 22 })).toBe(22)
})
