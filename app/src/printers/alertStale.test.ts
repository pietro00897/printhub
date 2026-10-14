import { expect, test } from 'vitest'
import { ALERT_STALE_MS, isStaleOpenAlert } from './alertStale'

const NOW = Date.parse('2026-10-14T12:00:00Z')
const at = (agoMs: number) => new Date(NOW - agoMs).toISOString()

test('open com mais de 2 h é velho; até 2 h não; outros status nunca', () => {
  expect(isStaleOpenAlert({ status: 'open', createdAt: at(ALERT_STALE_MS + 1000) }, NOW)).toBe(true)
  expect(isStaleOpenAlert({ status: 'open', createdAt: at(ALERT_STALE_MS - 1000) }, NOW)).toBe(false)
  expect(isStaleOpenAlert({ status: 'paused', createdAt: at(10 * ALERT_STALE_MS) }, NOW)).toBe(false)
})
