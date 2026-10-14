import { describe, expect, it, vi } from 'vitest'
import { createHistory } from './history'

function setup(grams: unknown = [{ tool: 0, grams: 12 }]) {
  const cloud = { insertHistory: vi.fn(async () => {}) }
  const fileGrams = vi.fn(async () => grams as never)
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const sleep = vi.fn(async () => {})
  const clock = { t: new Date('2026-10-14T12:00:00Z') }
  const h = createHistory({ cloud, drivers: new Map([['p1', { fileGrams }]]), log, now: () => clock.t, sleep })
  return { h, cloud, fileGrams, log, sleep, clock }
}
const rec = { printerId: 'p1', fileName: 'Peca.gcode', startedAt: new Date('2026-10-14T10:00:00Z'), result: 'completed' as const }

describe('history', () => {
  it('grava gramas do driver e project/part do último print do app', async () => {
    const s = setup()
    s.h.noteStart('p1', { fileName: 'peca.gcode', projectId: 'pr', partId: 'pa' })
    await s.h.record(rec)
    expect(s.cloud.insertHistory).toHaveBeenCalledWith({
      printer_id: 'p1', file_name: 'Peca.gcode', started_at: '2026-10-14T10:00:00.000Z', finished_at: '2026-10-14T12:00:00.000Z',
      result: 'completed', grams: [{ tool: 0, grams: 12 }], project_id: 'pr', part_id: 'pa',
    })
  })
  it('sem gramas → null; sem print do app → ids null', async () => {
    const s = setup(null)
    await s.h.record(rec)
    expect(s.cloud.insertHistory).toHaveBeenCalledWith(expect.objectContaining({ grams: null, project_id: null, part_id: null }))
  })
  it('não associa um print do app antigo e de outro arquivo', async () => {
    const s = setup()
    s.h.noteStart('p1', { fileName: 'outro.gcode', projectId: 'pr' })
    await s.h.record({ ...rec, startedAt: new Date('2026-10-14T20:00:00Z') })
    expect(s.cloud.insertHistory).toHaveBeenCalledWith(expect.objectContaining({ project_id: null }))
  })
  it('erro do fileGrams e do insert não propaga', async () => {
    const s = setup()
    s.fileGrams.mockRejectedValueOnce(new Error('x'))
    s.cloud.insertHistory.mockRejectedValueOnce(new Error('y'))
    await expect(s.h.record(rec)).resolves.toBeUndefined()
    expect(s.cloud.insertHistory).toHaveBeenCalledTimes(2) // a 2ª tentativa passa
  })
  it('tenta 3 vezes com espera e então guarda na fila', async () => {
    const s = setup()
    s.cloud.insertHistory.mockRejectedValue(new Error('rede'))
    await s.h.record(rec)
    expect(s.cloud.insertHistory).toHaveBeenCalledTimes(3)
    expect(s.sleep).toHaveBeenCalledTimes(2)
    expect(s.h.pending()).toBe(1)
    expect(s.log.error).toHaveBeenCalled()
  })
  it('a fila é regravada no próximo registro (sem duplicar)', async () => {
    const s = setup()
    s.cloud.insertHistory.mockRejectedValue(new Error('rede'))
    await s.h.record(rec)
    s.cloud.insertHistory.mockReset().mockResolvedValue(undefined)
    await s.h.record({ ...rec, fileName: 'Outra.gcode' })
    expect(s.cloud.insertHistory).toHaveBeenCalledTimes(2)
    expect(s.h.pending()).toBe(0)
  })
  it('noteStart expira em 24 h', async () => {
    const s = setup()
    s.h.noteStart('p1', { fileName: 'Peca.gcode', projectId: 'pr', partId: 'pa' })
    s.clock.t = new Date('2026-10-15T12:00:01Z')
    await s.h.record({ ...rec, startedAt: new Date('2026-10-15T11:00:00Z') })
    expect(s.cloud.insertHistory).toHaveBeenCalledWith(expect.objectContaining({ project_id: null, part_id: null }))
  })
})
