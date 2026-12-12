import { expect, test } from 'vitest'
import { formatGrams, formatNumbers, formatSource, formatWhen, fileExtension } from './slicedFormat'

const now = new Date(2026, 11, 12, 16, 0) // 12 dez 2026

test('gramas', () => {
  expect(formatGrams(52.2)).toBe('52 g')
  expect(formatGrams(0)).toBe('sem peso')
  expect(formatGrams(null)).toBe('sem peso')
})

test('numeros: peso, tempo e cores', () => {
  expect(formatNumbers(52, 3.2, 2)).toBe('52 g · 3h12 · 2 cores')
  expect(formatNumbers(52, 3.2, 1)).toBe('52 g · 3h12')
  expect(formatNumbers(null, null, 0)).toBe('sem peso · sem tempo')
})

test('origem', () => {
  expect(formatSource('flash-studio')).toBe('Flash Studio')
  expect(formatSource('orcaslicer')).toBe('OrcaSlicer')
  expect(formatSource('folder')).toBe('Pasta')
  expect(formatSource('moonraker')).toBe('Moonraker')
  expect(formatSource('')).toBe('Pasta')
  expect(formatSource('Xyz')).toBe('Xyz')
})

test('quando', () => {
  expect(formatWhen(new Date(2026, 11, 12, 14, 32).toISOString(), now)).toBe('hoje, 14:32')
  expect(formatWhen(new Date(2026, 11, 11, 18, 40).toISOString(), now)).toBe('ontem, 18:40')
  expect(formatWhen(new Date(2026, 11, 3, 9, 10).toISOString(), now)).toBe('3 dez, 09:10')
  expect(formatWhen(new Date(2025, 11, 3, 9, 10).toISOString(), now)).toBe('3 dez 2025')
  expect(formatWhen('lixo', now)).toBe('')
})

test('extensao', () => {
  expect(fileExtension('a.b.gcode')).toBe('GCODE')
  expect(fileExtension('x.3mf')).toBe('3MF')
  expect(fileExtension('semext')).toBe('')
})
