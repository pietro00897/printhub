import { describe, expect, it, vi } from 'vitest'
import { createHistory } from './history'

function setup(grams: unknown = [{ tool: 0, grams: 12 }], finishedJob?: (n: string | null) => Promise<unknown>) {
  const cloud = { insertHistory: vi.fn(async () => {}) }
  const fileGrams = vi.fn(async () => grams as never)
  const fj = finishedJob ? vi.fn(finishedJob as never) : undefined
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const sleep = vi.fn(async () => {})
  const clock = { t: new Date('2026-10-14T12:00:00Z') }
  const h = createHistory({ cloud, drivers: new Map([['p1', fj ? { fileGrams, finishedJob: fj } : { fileGrams }]]), log, now: () => clock.t, sleep })
  return { h, cloud, fileGrams, finishedJob: fj, log, sleep, clock }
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
      external_id: null, progress: null,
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

  describe('com finishedJob (Moonraker)', () => {
    const job = (o: object = {}) => async () => ({ externalId: '000122', result: 'cancelled', fileName: 'Peca.gcode', usedGrams: [{ tool: 0, grams: 10.3 }], progress: 0.43, ...o })

    it('cancelada: gramas gastas, external_id e progress do trabalho', async () => {
      const s = setup([{ tool: 0, grams: 24 }], job())
      await s.h.record({ ...rec, result: 'cancelled', progress: 0.4 })
      expect(s.finishedJob).toHaveBeenCalledWith('Peca.gcode')
      expect(s.cloud.insertHistory).toHaveBeenCalledWith(
        expect.objectContaining({ result: 'cancelled', grams: [{ tool: 0, grams: 10.3 }], external_id: '000122', progress: 0.43 }),
      )
    })
    it('o resultado do Moonraker vence o do monitor', async () => {
      const s = setup([{ tool: 0, grams: 24 }], job({ result: 'error' }))
      await s.h.record({ ...rec, result: 'cancelled' })
      expect(s.cloud.insertHistory).toHaveBeenCalledWith(expect.objectContaining({ result: 'error' }))
    })
    it('concluída: gramas do arquivo e progress null', async () => {
      const s = setup([{ tool: 0, grams: 24 }], job({ result: 'completed', usedGrams: [{ tool: 0, grams: 23 }], progress: 1 }))
      await s.h.record({ ...rec, result: 'completed' })
      expect(s.cloud.insertHistory).toHaveBeenCalledWith(
        expect.objectContaining({ result: 'completed', grams: [{ tool: 0, grams: 24 }], external_id: '000122', progress: null }),
      )
    })
    it('sem gramas gastas: progress x gramas do arquivo por ferramenta, arredondado a 0,1 g', async () => {
      const s = setup([{ tool: 0, grams: 10 }, { tool: 1, grams: 5.5 }], job({ usedGrams: null, progress: 0.43 }))
      await s.h.record({ ...rec, result: 'cancelled' })
      expect(s.cloud.insertHistory).toHaveBeenCalledWith(
        expect.objectContaining({ grams: [{ tool: 0, grams: 4.3 }, { tool: 1, grams: 2.4 }], progress: 0.43 }),
      )
    })
    it('sem progress no trabalho, usa o do monitor', async () => {
      const s = setup([{ tool: 0, grams: 20 }], job({ usedGrams: null, progress: null }))
      await s.h.record({ ...rec, result: 'cancelled', progress: 0.5 })
      expect(s.cloud.insertHistory).toHaveBeenCalledWith(expect.objectContaining({ grams: [{ tool: 0, grams: 10 }], progress: 0.5 }))
    })
    it('sem nenhum progresso: progress e grams null (nao inventa 0)', async () => {
      const s = setup([{ tool: 0, grams: 20 }], job({ usedGrams: null, progress: null }))
      await s.h.record({ ...rec, result: 'cancelled' })
      expect(s.cloud.insertHistory).toHaveBeenCalledWith(expect.objectContaining({ grams: null, progress: null, external_id: '000122' }))
    })
    it('finishedJob devolve null: resultado do monitor, sem external_id, progress do monitor', async () => {
      const s = setup([{ tool: 0, grams: 20 }], async () => null)
      await s.h.record({ ...rec, result: 'cancelled', progress: 0.5 })
      expect(s.cloud.insertHistory).toHaveBeenCalledWith(
        expect.objectContaining({ result: 'cancelled', grams: [{ tool: 0, grams: 10 }], external_id: null, progress: 0.5 }),
      )
    })
    it('finishedJob que lanca nao impede a gravacao', async () => {
      const s = setup([{ tool: 0, grams: 20 }], async () => {
        throw new Error('x')
      })
      await s.h.record({ ...rec, result: 'cancelled' })
      expect(s.cloud.insertHistory).toHaveBeenCalledTimes(1)
    })
    it('duplicata (insertHistory resolve sem lancar) nao fica na fila', async () => {
      const s = setup([{ tool: 0, grams: 20 }], job())
      await s.h.record({ ...rec, result: 'cancelled' })
      expect(s.h.pending()).toBe(0)
    })
  })

  it('driver sem finishedJob (AD5X): cancelada segue com as gramas do arquivo e progress null', async () => {
    const s = setup()
    await s.h.record({ ...rec, result: 'cancelled', progress: 0.5 })
    expect(s.cloud.insertHistory).toHaveBeenCalledWith(
      expect.objectContaining({ result: 'cancelled', grams: [{ tool: 0, grams: 12 }], external_id: null, progress: null }),
    )
  })
})
