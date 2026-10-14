import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PrinterStatus } from '../printers/types'
import { createWatcher } from './watcher'

const INTERVAL = 15_000
const status = (state: PrinterStatus['state'], fileName: string | null = 'a.gcode'): PrinterStatus => ({
  state, progress: 0.3, fileName, elapsedS: null, remainingS: null, nozzle: 200, nozzleTarget: 200, bed: 60, bedTarget: 60, light: null, message: null,
})

function setup(over: { score?: number; autoPauseMin?: number; startedAgoMs?: number; enabled?: boolean } = {}) {
  const t = {
    state: 'printing' as PrinterStatus['state'],
    score: over.score ?? 0.9,
    cloudStatus: 'open' as string | null,
    detectDelay: 0,
    startedAt: Date.now() - (over.startedAgoMs ?? 5 * 60_000),
  }
  const driver = { snapshot: vi.fn(async () => Buffer.from('jpg')), pause: vi.fn(async () => {}) }
  const ai: Array<{ state: string; score: number | null }> = []
  const monitor = {
    statusOf: () => status(t.state),
    printStartedAt: () => t.startedAt,
    setAi: vi.fn((_id: string, a: { state: string; score: number | null }) => ai.push(a)),
  }
  const alerts = {
    open: vi.fn(async () => ({ id: 'al1' })),
    status: vi.fn(async () => t.cloudStatus as never),
    mark: vi.fn(async () => {}),
    notifyAutoPaused: vi.fn(async () => {}),
  }
  const detect = vi.fn(async () => {
    if (t.detectDelay) await new Promise((r) => setTimeout(r, t.detectDelay))
    return { score: t.score, detections: [] }
  })
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const w = createWatcher({
    printerId: 'p1', driver, monitor, alerts,
    settings: { printer: () => ({ name: 'Ender', enabled: over.enabled ?? true, sensitivity: 'media' as const, autoPauseMin: over.autoPauseMin ?? 5 }) },
    detector: async () => ({ detect }), log, intervalMs: INTERVAL,
  })
  return { t, w, driver, monitor, alerts, detect, ai, log }
}

const run = (ms: number) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('watcher', () => {
  it('publica watching com o score e não alerta com score baixo', async () => {
    const s = setup({ score: 0.05 })
    s.w.start()
    await run(INTERVAL * 5)
    expect(s.alerts.open).not.toHaveBeenCalled()
    expect(s.ai.at(-1)).toEqual({ state: 'watching', score: expect.closeTo(0.05) })
    s.w.stop()
  })

  it('nos primeiros 90 s publica warming e não alerta', async () => {
    const s = setup({ startedAgoMs: 0 })
    s.w.start()
    await run(INTERVAL * 5)
    expect(s.alerts.open).not.toHaveBeenCalled()
    expect(s.ai.at(-1)?.state).toBe('warming')
    await run(INTERVAL * 5)
    expect(s.alerts.open).toHaveBeenCalledTimes(1)
    s.w.stop()
  })

  it('trigger → abre um alerta só, com a foto, e publica alert', async () => {
    const s = setup()
    s.w.start()
    await run(INTERVAL * 8)
    expect(s.alerts.open).toHaveBeenCalledTimes(1)
    expect(s.alerts.open).toHaveBeenCalledWith(expect.objectContaining({ printerId: 'p1', printerName: 'Ender', fileName: 'a.gcode', autoPauseMin: 5, jpeg: Buffer.from('jpg') }))
    expect(s.ai.at(-1)?.state).toBe('alert')
    s.w.stop()
  })

  it('auto-pause aos 5 min se o score continua alto: pausa, marca auto_paused e avisa', async () => {
    const s = setup()
    s.w.start()
    await run(INTERVAL * 3) // alerta aberto no 3º frame (t = 45 s)
    expect(s.alerts.open).toHaveBeenCalled()
    await run(5 * 60_000 - INTERVAL)
    expect(s.driver.pause).not.toHaveBeenCalled()
    await run(INTERVAL + 1000)
    expect(s.driver.pause).toHaveBeenCalledTimes(1)
    expect(s.alerts.mark).toHaveBeenCalledWith('al1', 'auto_paused', 'agent', ['open'])
    expect(s.alerts.notifyAutoPaused).toHaveBeenCalledWith('Ender')
    s.w.stop()
  })

  it('não pausa quando o score caiu: resolve o alerta', async () => {
    const s = setup()
    s.w.start()
    await run(INTERVAL * 3)
    s.t.score = 0
    await run(4 * 60_000) // smoothed < 0,28
    await run(60_000 + 1000)
    expect(s.driver.pause).not.toHaveBeenCalled()
    expect(s.alerts.mark).toHaveBeenCalledWith('al1', 'resolved', 'agent', ['open'])
    s.w.stop()
  })

  it('autoPauseMin = 0: só avisa, nunca pausa', async () => {
    const s = setup({ autoPauseMin: 0 })
    s.w.start()
    await run(20 * 60_000)
    expect(s.alerts.open).toHaveBeenCalledTimes(1)
    expect(s.driver.pause).not.toHaveBeenCalled()
    s.w.stop()
  })

  it('auto-pause sem rede: o status da nuvem é null e vale o estado local', async () => {
    const s = setup()
    s.t.cloudStatus = null
    s.w.start()
    await run(5 * 60_000 + INTERVAL * 4)
    expect(s.driver.pause).toHaveBeenCalledTimes(1)
    s.w.stop()
  })

  it('"Está tudo bem" (ignored) cancela o auto-pause e silencia o scorer', async () => {
    const s = setup()
    s.w.start()
    await run(INTERVAL * 3)
    s.t.cloudStatus = 'ignored'
    await run(10 * 60_000)
    expect(s.driver.pause).not.toHaveBeenCalled()
    // score segue alto, mas não abre outro alerta (histerese)
    expect(s.alerts.open).toHaveBeenCalledTimes(1)
    // cai bem abaixo da metade do limiar e volta a subir → novo alerta
    s.t.score = 0
    await run(INTERVAL * 12)
    s.t.score = 0.9
    await run(INTERVAL * 6)
    expect(s.alerts.open).toHaveBeenCalledTimes(2)
    s.w.stop()
  })

  it('alerta tratado por outro lado (paused) cancela o auto-pause', async () => {
    const s = setup()
    s.w.start()
    await run(INTERVAL * 3)
    s.t.cloudStatus = 'paused'
    await run(10 * 60_000)
    expect(s.driver.pause).not.toHaveBeenCalled()
    s.w.stop()
  })

  it('fim da impressão → resolved e o scorer recomeça', async () => {
    const s = setup()
    s.w.start()
    await run(INTERVAL * 3)
    s.t.state = 'finished'
    await run(INTERVAL)
    expect(s.alerts.mark).toHaveBeenCalledWith('al1', 'resolved', 'agent', ['open', 'ignored'])
    expect(s.ai.at(-1)?.state).toBe('off')
    await run(10 * 60_000)
    expect(s.driver.pause).not.toHaveBeenCalled() // timer cancelado
    s.w.stop()
  })

  it('IA desligada na impressora: off, sem snapshot', async () => {
    const s = setup({ enabled: false })
    s.w.start()
    await run(INTERVAL * 3)
    expect(s.driver.snapshot).not.toHaveBeenCalled()
    expect(s.ai.at(-1)).toEqual({ state: 'off', score: null })
    s.w.stop()
  })

  it('modelo indisponível: error, sem snapshot', async () => {
    const s = setup()
    const w = createWatcher({
      printerId: 'p1', driver: s.driver, monitor: s.monitor, alerts: s.alerts, detector: async () => null,
      settings: { printer: () => ({ name: 'Ender', enabled: true, sensitivity: 'media', autoPauseMin: 5 }) }, log: s.log, intervalMs: INTERVAL,
    })
    w.start()
    await run(INTERVAL * 2)
    expect(s.ai.at(-1)).toEqual({ state: 'error', score: null })
    expect(s.driver.snapshot).not.toHaveBeenCalled()
    w.stop()
  })

  it('pula o ciclo quando a inferência demora mais que o intervalo', async () => {
    const s = setup({ score: 0.05 })
    s.t.detectDelay = INTERVAL * 2.5
    s.w.start()
    await run(INTERVAL * 6)
    // ciclos em 15 s, 60 s (o de 30 e 45 s foram pulados) ...
    expect(s.detect.mock.calls.length).toBeLessThanOrEqual(2)
    expect(s.detect.mock.calls.length).toBeGreaterThanOrEqual(1)
    s.w.stop()
  })
})
