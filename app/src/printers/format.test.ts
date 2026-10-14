import { expect, test } from 'vitest'
import { formatAgo, formatRemaining, formatTemp } from './format'

test('formatTemp', () => {
  expect(formatTemp(211.6, 215)).toBe('212/215 °C')
  expect(formatTemp(24, 0)).toBe('24 °C')
  expect(formatTemp(24, null)).toBe('24 °C')
  expect(formatTemp(null, 200)).toBe('—')
})

test('formatRemaining', () => {
  expect(formatRemaining(3900)).toBe('1h 05min')
  expect(formatRemaining(720)).toBe('12min')
  expect(formatRemaining(20)).toBe('<1min')
  expect(formatRemaining(null)).toBe('—')
})

test('formatAgo', () => {
  const now = Date.parse('2026-10-14T12:00:00Z')
  expect(formatAgo('2026-10-14T11:59:48Z', now)).toBe('há 12 s')
  expect(formatAgo('2026-10-14T11:55:00Z', now)).toBe('há 5 min')
  expect(formatAgo('2026-10-14T09:00:00Z', now)).toBe('há 3 h')
  expect(formatAgo('2026-10-12T12:00:00Z', now)).toBe('há 2 d')
  expect(formatAgo('2026-10-14T12:00:05Z', now)).toBe('há 0 s')
})
