import { expect, test } from 'vitest'
import { formatHours, parseDurationToHours, parseHoursInput } from './duration'

test('parseDurationToHours', () => {
  expect(parseDurationToHours('4h 20m 5s')).toBeCloseTo(4.3347, 3)
  expect(parseDurationToHours('1d 2h 3m 4s')).toBeCloseTo(26.0511, 3)
  expect(parseDurationToHours('35m')).toBeCloseTo(0.5833, 3)
  expect(parseDurationToHours('4h20m5s')).toBeCloseTo(4.3347, 3)
  expect(parseDurationToHours('sem tempo')).toBeUndefined()
})

test.each([
  ['4h20', 4 + 20 / 60],
  ['4h', 4],
  ['4h 20m', 4 + 20 / 60],
  ['4:30', 4.5],
  ['4,5', 4.5],
  ['4.5', 4.5],
  ['20m', 20 / 60],
])('parseHoursInput(%s)', (input, hours) => expect(parseHoursInput(input)).toBeCloseTo(hours, 5))

test('parseHoursInput inválido', () => {
  expect(parseHoursInput('')).toBeUndefined()
  expect(parseHoursInput('abc')).toBeUndefined()
})

test('formatHours', () => {
  expect(formatHours(4 + 20 / 60)).toBe('4h20')
  expect(formatHours(0.5)).toBe('0h30')
})
