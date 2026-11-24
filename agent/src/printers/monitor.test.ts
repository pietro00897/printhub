import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMonitor, isRelevantChange } from './monitor'
import type { PrinterStatus } from './types'

const st = (o: Partial<PrinterStatus> = {}): PrinterStatus => ({
  state: 'idle', progress: 0, fileName: null, elapsedS: null, remainingS: null,
  nozzle: 25, nozzleTarget: 0, bed: 25, bedTarget: 0, light: null, message: null, ...o,
})

function setup(seq: Array<PrinterStatus | Error>, over: { viewed?: boolean } = {}) {
  const queue = [...seq]
  let last: PrinterStatus | Error = queue[0]
  const driver = {
    status: vi.fn(async () => {
      if (queue.length > 0) last = queue.shift()!
      if (last instanceof Error) throw last
      return last
    }),
  }
  const cloud = { upsertPrinterStatus: vi.fn(async () => {}) }
  const history = { record: vi.fn(async () => {}) }
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const onFirstStatus = vi.fn()
  const m = createMonitor({ cloud, history, printers: [{ printerId: 'p1', driver }], log, isViewed: () => over.viewed === true, onFirstStatus })
  return { m, driver, cloud, history, onFirstStatus }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('isRelevantChange', () => {
  it('ignora ruído e pega estado, progresso ±1% e temperatura ±1 °C', () => {
    const a = st({ progress: 0.5, nozzle: 200 })
    expect(isRelevantChange(a, st({ progress: 0.505, nozzle: 200.4 }))).toBe(false)
    expect(isRelevantChange(a, st({ progress: 0.52, nozzle: 200 }))).toBe(true)
    expect(isRelevantChange(a, st({ progress: 0.5, nozzle: 201.5 }))).toBe(true)
    expect(isRelevantChange(a, st({ progress: 0.5, nozzle: 200, state: 'paused' }))).toBe(true)
  })
})

describe('createMonitor', () => {
  it('invalida a geração no reset e não restaura a autorização quando elapsed volta a subir', async () => {
    const s = setup([st({ state: 'printing', fileName: 'a.gcode', elapsedS: 145 })])
    s.m.start()
    await vi.advanceTimersByTimeAsync(0)
    const original = s.m.executionIdentity('p1')!
    expect(s.m.confirmExecution('p1', original.generation, st({ state: 'printing', fileName: 'a.gcode', elapsedS: 144.5 }))).toBe(true)
    expect(s.m.confirmExecution('p1', original.generation, st({ state: 'printing', fileName: 'a.gcode', elapsedS: 0 }))).toBe(false)
    expect(s.m.confirmExecution('p1', original.generation, st({ state: 'printing', fileName: 'a.gcode', elapsedS: 285 }))).toBe(false)
    expect(s.m.executionIdentity('p1')?.generation).not.toBe(original.generation)
    s.m.stop()
  })

  it('quedas pequenas acumuladas não escondem uma regressão maior que o quantum', async () => {
    const s = setup([st({ state: 'printing', fileName: 'a.gcode', elapsedS: 145 })])
    s.m.start()
    await vi.advanceTimersByTimeAsync(0)
    const original = s.m.executionIdentity('p1')!
    for (const elapsedS of [144.5, 144]) {
      expect(s.m.confirmExecution('p1', original.generation, st({ state: 'printing', fileName: 'a.gcode', elapsedS }))).toBe(true)
    }
    expect(s.m.confirmExecution('p1', original.generation, st({ state: 'printing', fileName: 'a.gcode', elapsedS: 143.5 }))).toBe(false)
    s.m.stop()
  })

  it('descarta resposta anterior ao stop/start e não duplica o loop de polling', async () => {
    const s = setup([st({ state: 'printing', fileName: 'new.gcode', elapsedS: 0 })])
    let finish!: (value: PrinterStatus) => void
    s.driver.status.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    s.m.start()
    await vi.advanceTimersByTimeAsync(0)
    s.m.stop()
    s.m.start()
    await vi.advanceTimersByTimeAsync(0)
    const current = s.m.executionIdentity('p1')
    finish(st({ state: 'printing', fileName: 'old.gcode', elapsedS: 500 }))
    await vi.advanceTimersByTimeAsync(0)
    expect(s.m.executionIdentity('p1')).toEqual(current)
    expect(s.m.statusOf('p1')?.fileName).toBe('new.gcode')
    await vi.advanceTimersByTimeAsync(5000)
    expect(s.driver.status).toHaveBeenCalledTimes(3)
    s.m.stop()
  })

  it('só faz upsert na mudança, e a cada 60 s mesmo sem mudança', async () => {
    const s = setup([st()])
    s.m.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(s.cloud.upsertPrinterStatus).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(50_000)
    expect(s.cloud.upsertPrinterStatus).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(s.cloud.upsertPrinterStatus).toHaveBeenCalledTimes(2)
    s.m.stop()
  })

  it('faz upsert quando o estado muda', async () => {
    const s = setup([st(), st({ state: 'printing', progress: 0.1, fileName: 'a.gcode' })])
    s.m.start()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(s.cloud.upsertPrinterStatus).toHaveBeenCalledTimes(2)
    expect(s.cloud.upsertPrinterStatus).toHaveBeenLastCalledWith(expect.objectContaining({ printer_id: 'p1', state: 'printing', file_name: 'a.gcode' }))
    s.m.stop()
  })

  it.each([
    ['finished', 'completed'],
    ['error', 'error'],
    ['idle', 'cancelled'],
  ] as const)('printing → %s grava histórico %s', async (state, result) => {
    const s = setup([st({ state: 'printing', fileName: 'a.gcode', elapsedS: 60 }), st({ state, fileName: 'a.gcode' })])
    s.m.start()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(s.history.record).toHaveBeenCalledTimes(1)
    expect(s.history.record).toHaveBeenCalledWith(expect.objectContaining({ printerId: 'p1', fileName: 'a.gcode', result }))
    s.m.stop()
  })

  it('passa o último progresso visto imprimindo no histórico', async () => {
    const s = setup([
      st({ state: 'printing', fileName: 'a.gcode', progress: 0.2, elapsedS: 60 }),
      st({ state: 'printing', fileName: 'a.gcode', progress: 0.43, elapsedS: 120 }),
      st({ state: 'idle', fileName: 'a.gcode', progress: 0 }),
    ])
    s.m.start()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(s.history.record).toHaveBeenCalledWith(expect.objectContaining({ result: 'cancelled', progress: 0.43 }))
    s.m.stop()
  })

  it('offline após 3 falhas; a volta do print terminado ainda grava histórico', async () => {
    const boom = new Error('x')
    const s = setup([st({ state: 'printing', fileName: 'a.gcode' }), boom, boom, st({ state: 'idle' })])
    s.m.start()
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(5_000)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(s.m.stateOf('p1')).toBe('printing')
    // terceira falha
    const s2 = setup([boom])
    s2.m.start()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(s2.m.stateOf('p1')).toBe('offline')
    expect(s2.cloud.upsertPrinterStatus).toHaveBeenCalledWith(expect.objectContaining({ state: 'offline', message: 'Impressora sem resposta.' }))
    s2.m.stop()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(s.history.record).toHaveBeenCalledWith(expect.objectContaining({ result: 'cancelled' }))
    s.m.stop()
  })

  it('poll de 2 s com espectadores', async () => {
    const s = setup([st()], { viewed: true })
    s.m.start()
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(6_000)
    expect(s.driver.status).toHaveBeenCalledTimes(4)
    s.m.stop()
  })

  it('inclui o snapshot_path depois de conhecido', async () => {
    const s = setup([st(), st({ state: 'printing', progress: 0.5 })])
    s.m.start()
    await vi.advanceTimersByTimeAsync(0)
    s.m.setSnapshotPath('p1', 'u/p1/latest.jpg')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(s.cloud.upsertPrinterStatus).toHaveBeenLastCalledWith(expect.objectContaining({ snapshot_path: 'u/p1/latest.jpg' }))
    s.m.stop()
  })

  it('imprimindo → offline → ociosa grava erro "interrompida"; sem queda grava cancelada', async () => {
    const boom = new Error('x')
    const s = setup([st({ state: 'printing', fileName: 'a.gcode' }), boom, boom, boom, boom, st({ state: 'idle' })])
    s.m.start()
    await vi.advanceTimersByTimeAsync(25_000)
    expect(s.history.record).toHaveBeenCalledTimes(1)
    expect(s.history.record).toHaveBeenCalledWith(expect.objectContaining({ result: 'error', message: 'Interrompida (impressora ficou offline)' }))
    s.m.stop()
  })

  it('queda curta (menos de 3 falhas) não conta como offline: continua cancelada', async () => {
    const boom = new Error('x')
    const s = setup([st({ state: 'printing', fileName: 'a.gcode' }), boom, st({ state: 'idle' })])
    s.m.start()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(s.history.record).toHaveBeenCalledWith(expect.objectContaining({ result: 'cancelled' }))
    s.m.stop()
  })

  it('onFirstStatus roda uma vez, só com status real', async () => {
    const boom = new Error('x')
    const s = setup([boom, boom, boom, st(), st()])
    s.m.start()
    await vi.advanceTimersByTimeAsync(40_000)
    expect(s.onFirstStatus).toHaveBeenCalledTimes(1)
    expect(s.onFirstStatus).toHaveBeenCalledWith('p1')
    s.m.stop()
  })

  it('markOffline publica offline sem derrubar se o upsert falhar', async () => {
    const s = setup([st()])
    await s.m.markOffline()
    expect(s.cloud.upsertPrinterStatus).toHaveBeenCalledWith(expect.objectContaining({ printer_id: 'p1', state: 'offline' }))
    s.cloud.upsertPrinterStatus.mockRejectedValueOnce(new Error('rede'))
    await expect(s.m.markOffline()).resolves.toBeUndefined()
  })

  it('publica ai_state/ai_score no upsert e re-publica quando a IA muda', async () => {
    const s = setup([st({ state: 'printing', fileName: 'a.gcode' })])
    s.m.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(s.cloud.upsertPrinterStatus).toHaveBeenLastCalledWith(expect.objectContaining({ ai_state: 'off', ai_score: null }))
    s.m.setAi('p1', { state: 'watching', score: 0.1234 })
    await vi.advanceTimersByTimeAsync(5_000)
    expect(s.cloud.upsertPrinterStatus).toHaveBeenCalledTimes(2)
    expect(s.cloud.upsertPrinterStatus).toHaveBeenLastCalledWith(expect.objectContaining({ ai_state: 'watching', ai_score: 0.123 }))
    s.m.setAi('p1', { state: 'watching', score: 0.125 }) // variação mínima: sem novo upsert
    await vi.advanceTimersByTimeAsync(5_000)
    expect(s.cloud.upsertPrinterStatus).toHaveBeenCalledTimes(2)
    s.m.stop()
  })

  it('statusOf e printStartedAt expõem o estado da impressão', async () => {
    const s = setup([st({ state: 'printing', elapsedS: 60 })])
    expect(s.m.statusOf('p1')).toBeNull()
    expect(s.m.printStartedAt('p1')).toBeNull()
    s.m.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(s.m.statusOf('p1')?.state).toBe('printing')
    expect(s.m.printStartedAt('p1')).toBe(Date.now() - 60_000)
    s.m.stop()
  })

  it('markOffline publica a IA como off', async () => {
    const s = setup([st()])
    await s.m.markOffline()
    expect(s.cloud.upsertPrinterStatus).toHaveBeenCalledWith(expect.objectContaining({ ai_state: 'off', ai_score: null }))
  })
})
