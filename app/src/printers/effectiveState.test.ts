import { expect, test } from 'vitest'
import type { PrinterStatus } from '../domain/types'
import { effectiveState, STALE_AFTER_MS } from './effectiveState'

const NOW = Date.parse('2026-10-14T12:00:00Z')
const st = (state: PrinterStatus['state'], agoMs: number): PrinterStatus => ({
  printerId: 'p1', agentId: 'a', state, progress: 0, fileName: null, elapsedS: null, remainingS: null, nozzle: null, nozzleTarget: null,
  bed: null, bedTarget: null, light: null, message: null, snapshotPath: null, aiState: 'off', aiScore: null, updatedAt: new Date(NOW - agoMs).toISOString(),
})

test('sem status: offline', () => {
  expect(effectiveState(undefined, NOW)).toBe('offline')
})

test('recente mantém o estado; passou de 150 s vira offline', () => {
  expect(STALE_AFTER_MS).toBe(150_000)
  expect(effectiveState(st('printing', 149_000), NOW)).toBe('printing')
  expect(effectiveState(st('printing', 150_000), NOW)).toBe('printing')
  expect(effectiveState(st('printing', 150_001), NOW)).toBe('offline')
  expect(effectiveState(st('idle', 10 * 60_000), NOW)).toBe('offline')
})

test('updatedAt ilegível não derruba o estado', () => {
  expect(effectiveState({ ...st('idle', 0), updatedAt: '' }, NOW)).toBe('idle')
})
