import { expect, test } from 'vitest'
import type { PrintHistory } from '../domain/types'
import { atProgress, consumeNote, noticeGrams, noticeText, prefillFilaments } from './deductionText'

const h = (p: Partial<PrintHistory> = {}): PrintHistory => ({
  id: 'h', printerId: 'p', fileName: 'a.gcode', startedAt: '', finishedAt: '', result: 'cancelled',
  grams: [{ tool: 0, grams: 52 }], projectId: null, partId: null, deducted: false, progress: 0.43, externalId: null, ...p,
})

test('percentual arredonda para baixo e 0 vira início', () => {
  expect(atProgress(0.999)).toBe('em 99%')
  expect(atProgress(0.004)).toBe('no início')
})
test('gramas do aviso: mínimo 1', () => {
  expect(noticeGrams(0.2)).toBe(1)
  expect(noticeGrams(0)).toBe(0)
})
test('textos do aviso', () => {
  expect(noticeText(h(), 'Neptune')).toBe('Neptune: a.gcode cancelada em 43% — descontar ~52 g do estoque (estimativa)?')
  expect(noticeText(h({ result: 'error', grams: null }), 'Neptune')).toBe('Neptune: a.gcode interrompida em 43% (queda ou erro) — descontar do estoque?')
})
test('nota do consumo', () => {
  expect(consumeNote(h(), 'Vaso')).toBe('Impressão cancelada (43%): Vaso — a.gcode')
  expect(consumeNote(h({ result: 'completed' }), null)).toBe('Impressão: a.gcode')
})
test('prefill por posição ou vazio', () => {
  expect(prefillFilaments(['a'], 1)).toEqual(['a'])
  expect(prefillFilaments(['a', 'b'], 2)).toEqual(['a', 'b'])
  expect(prefillFilaments(['a', 'b', 'c'], 1)).toEqual([''])
})
