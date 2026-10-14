import { describe, expect, it, vi } from 'vitest'
import { createHistory } from './history'

function setup(grams: unknown = [{ tool: 0, grams: 12 }]) {
  const cloud = { insertHistory: vi.fn(async () => {}) }
  const fileGrams = vi.fn(async () => grams as never)
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const now = () => new Date('2026-10-14T12:00:00Z')
  const h = createHistory({ cloud, drivers: new Map([['p1', { fileGrams }]]), log, now })
  return { h, cloud, fileGrams, log }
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
    expect(s.log.error).toHaveBeenCalled()
  })
})
