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
  ['37', 37],
  ['37min', 37 / 60],
  ['37 min', 37 / 60],
  ['37 minutos', 37 / 60],
  ['82min', 82 / 60],
  ['1h 22min', 1 + 22 / 60],
  ['1h22min', 1 + 22 / 60],
  ['1 h 22', 1 + 22 / 60],
  ['2h', 2],
  ['2 horas', 2],
  ['1:22', 1 + 22 / 60],
  ['0h37', 37 / 60],
  ['1,5', 1.5],
  ['1d 2h', 26],
])('parseHoursInput(%s)', (input, hours) => expect(parseHoursInput(input)).toBeCloseTo(hours, 5))

test('parseHoursInput inválido', () => {
  expect(parseHoursInput('')).toBeUndefined()
  expect(parseHoursInput('abc')).toBeUndefined()
  expect(parseHoursInput('1h82')).toBeUndefined()
  expect(parseHoursInput('1h 82min')).toBeUndefined()
})

test('formatHours', () => {
  expect(formatHours(4 + 20 / 60)).toBe('4h20')
  expect(formatHours(0.5)).toBe('0h30')
})
