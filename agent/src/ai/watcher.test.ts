import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Capability, PrinterStatus } from '../printers/types'
import { createWatcher } from './watcher'

const INTERVAL = 15_000
const status = (state: PrinterStatus['state'], fileName: string | null = 'a.gcode'): PrinterStatus => ({
  state, progress: 0.3, fileName, elapsedS: null, remainingS: null, nozzle: 200, nozzleTarget: 200, bed: 60, bedTarget: 60, light: null, message: null,
})

function setup(over: { score?: number; autoPauseMin?: number; startedAgoMs?: number; enabled?: boolean; noPause?: boolean } = {}) {
  const t = {
    state: 'printing' as PrinterStatus['state'],
    score: over.score ?? 0.9,
    cloudStatus: 'open' as string | null,
    detectDelay: 0,
    openDelay: 0,
    known: true,
    openRows: [] as Array<{ id: string; createdAt: number }> | null,
    startedAt: Date.now() - (over.startedAgoMs ?? 5 * 60_000),
  }
  const driver = { capabilities: (over.noPause ? ['camera'] : ['pause', 'camera']) as Capability[], status: vi.fn(async () => status(t.state)), snapshot: vi.fn(async () => Buffer.from('jpg')), pause: vi.fn(async () => {}) }
  const ai: Array<{ state: string; score: number | null }> = []
  const monitor = {
    statusOf: () => status(t.state),
    printStartedAt: () => t.startedAt,
    executionIdentity: () => ({ generation: 1, startedAt: t.startedAt, fileName: 'a.gcode' }),
    confirmExecution: () => true,
    setAi: vi.fn((_id: string, a: { state: string; score: number | null }) => ai.push(a)),
  }
  const alerts = {
    open: vi.fn(async () => {
      if (t.openDelay) await new Promise((r) => setTimeout(r, t.openDelay))
      return { id: 'al1' }
    }),
    status: vi.fn(async () => t.cloudStatus as never),
    mark: vi.fn(async (_id: string, status: string) => {
      if (status === 'open') t.cloudStatus = 'open'
    }),
    notifyAutoPaused: vi.fn(),
    listOpen: vi.fn(async () => t.openRows),
    flush: vi.fn(async () => {}),
  }
  const detect = vi.fn(async () => {
    if (t.detectDelay) await new Promise((r) => setTimeout(r, t.detectDelay))
    return { score: t.score, detections: [] }
  })
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const recycle = vi.fn()
  const w = createWatcher({
    printerId: 'p1', driver, monitor, alerts,
    settings: {
      known: () => t.known,
      refresh: async () => true,
      pauseAuthorization: () => t.known ? 1 : null,
      printer: () => ({ name: 'Ender', enabled: over.enabled ?? true, sensitivity: 'media' as const, autoPauseMin: over.autoPauseMin ?? 5 }),
    },
    detector: async () => ({ detect }), log, intervalMs: INTERVAL, recycleDetector: recycle,
  })
  return { t, w, driver, monitor, alerts, detect, ai, log, recycle }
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

  it('driver sem a capability pause: alerta sem pausa e sem auto-pause', async () => {
    const s = setup({ noPause: true })
    s.w.start()
    await run(INTERVAL * 3)
    expect(s.alerts.open).toHaveBeenCalledWith(expect.objectContaining({ canPause: false, autoPauseMin: 0 }))
    await run(10 * 60_000)
    expect(s.driver.pause).not.toHaveBeenCalled()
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

  it('sem confirmação do alerta na nuvem: só avisa, não pausa', async () => {
    const s = setup()
    s.t.cloudStatus = null
    s.w.start()
    await run(5 * 60_000 + INTERVAL * 4)
    expect(s.driver.pause).not.toHaveBeenCalled()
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
    await run(INTERVAL)
    s.t.state = 'paused' // a pausa pedida aconteceu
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
      settings: { known: () => true, refresh: async () => true, pauseAuthorization: () => 1, printer: () => ({ name: 'Ender', enabled: true, sensitivity: 'media', autoPauseMin: 5 }) }, log: s.log, intervalMs: INTERVAL,
    })
    w.start()
    await run(INTERVAL * 2)
    expect(s.ai.at(-1)).toEqual({ state: 'error', score: null })
    expect(s.driver.snapshot).not.toHaveBeenCalled()
    w.stop()
  })

  it('pula o ciclo quando a inferência demora mais que o intervalo', async () => {
    const s = setup({ score: 0.05 })
    s.t.detectDelay = 20_000
    s.w.start()
    await run(INTERVAL * 6)
    // ciclos em 15 s, 45 s, 75 s (os de 30, 60 e 90 s foram pulados)
    expect(s.detect.mock.calls.length).toBeLessThanOrEqual(3)
    expect(s.detect.mock.calls.length).toBeGreaterThanOrEqual(1)
    s.w.stop()
  })

  it('sem configuração carregada (unknown): off, não monitora nem pausa, avisa uma vez', async () => {
    const s = setup()
    s.t.known = false
    s.w.start()
    await run(INTERVAL * 10)
    expect(s.driver.snapshot).not.toHaveBeenCalled()
    expect(s.alerts.open).not.toHaveBeenCalled()
    expect(s.driver.pause).not.toHaveBeenCalled()
    expect(s.ai.at(-1)).toEqual({ state: 'off', score: null })
    expect(s.log.warn).toHaveBeenCalledTimes(1)
    expect(s.log.warn).toHaveBeenCalledWith(expect.stringContaining('configurações ainda não carregadas'))
    s.t.known = true
    await run(INTERVAL * 8)
    expect(s.alerts.open).toHaveBeenCalledTimes(1)
    s.w.stop()
  })
})

describe('watcher: pausa e retomada', () => {
  it('ao retomar depois de uma pausa, o aquecimento de 90 s recomeça e o score zera', async () => {
    const s = setup({ score: 0.05 })
    s.w.start()
    await run(INTERVAL * 3)
    expect(s.ai.at(-1)?.state).toBe('watching')
    s.t.state = 'paused'
    await run(INTERVAL * 2)
    s.t.state = 'printing'
    s.t.score = 0.9
    await run(INTERVAL * 4) // 60 s depois de retomar
    expect(s.alerts.open).not.toHaveBeenCalled()
    expect(s.ai.at(-1)?.state).toBe('warming')
    await run(INTERVAL * 5)
    expect(s.alerts.open).toHaveBeenCalledTimes(1)
    s.w.stop()
  })

  it('o score alto de antes da pausa não vaza para depois (scorer.reset)', async () => {
    const s = setup({ score: 0.35 }) // abaixo do limiar 0,4
    s.w.start()
    await run(INTERVAL * 3)
    expect(s.ai.at(-1)?.score).toBeGreaterThan(0.3)
    s.t.state = 'paused'
    await run(INTERVAL)
    expect(s.ai.at(-1)?.score).toBe(0)
    s.w.stop()
  })

  it('alerta virou paused (ntfy) e a impressora pausou: ao retomar, aquece de novo', async () => {
    const s = setup()
    s.w.start()
    await run(INTERVAL * 3)
    expect(s.alerts.open).toHaveBeenCalledTimes(1)
    s.t.cloudStatus = 'paused'
    await run(INTERVAL)
    s.t.state = 'paused'
    await run(INTERVAL * 2)
    s.t.state = 'printing'
    await run(INTERVAL * 4)
    expect(s.alerts.open).toHaveBeenCalledTimes(1)
    expect(s.ai.at(-1)?.state).toBe('warming')
    await run(INTERVAL * 5)
    expect(s.alerts.open).toHaveBeenCalledTimes(2)
    s.w.stop()
  })

  it('alerta paused mas a impressora segue imprimindo após 60 s: reabre o alerta e registra', async () => {
    const s = setup()
    s.w.start()
    await run(INTERVAL * 3)
    s.t.cloudStatus = 'paused'
    await run(INTERVAL * 3) // 45 s: ainda esperando a pausa
    expect(s.alerts.mark).not.toHaveBeenCalledWith('al1', 'open', 'agent', ['paused'])
    await run(INTERVAL * 3)
    expect(s.alerts.mark).toHaveBeenCalledWith('al1', 'open', 'agent', ['paused'])
    expect(s.log.warn).toHaveBeenCalledWith(expect.stringContaining('a pausa pedida pelo alerta não aconteceu'))
    expect(s.ai.at(-1)?.state).toBe('alert')
    // o alerta reaberto volta a valer: sem resposta, a pausa automática dispara
    await run(5 * 60_000 + INTERVAL)
    expect(s.driver.pause).toHaveBeenCalledTimes(1)
    s.w.stop()
  })

  it('pausa efetiva dentro dos 60 s: não reabre', async () => {
    const s = setup()
    s.w.start()
    await run(INTERVAL * 3)
    s.t.cloudStatus = 'paused'
    await run(INTERVAL)
    s.t.state = 'paused'
    await run(INTERVAL * 10)
    expect(s.alerts.mark).not.toHaveBeenCalledWith('al1', 'open', 'agent', ['paused'])
    s.w.stop()
  })
})

describe('watcher: alertas órfãos', () => {
  it('offline por mais de 2 min durante um alerta: resolve', async () => {
    const s = setup()
    s.w.start()
    await run(INTERVAL * 3)
    s.t.state = 'offline'
    await run(INTERVAL * 6) // 90 s
    expect(s.alerts.mark).not.toHaveBeenCalledWith('al1', 'resolved', 'agent', ['open'])
    await run(INTERVAL * 4) // > 2 min
    expect(s.alerts.mark).toHaveBeenCalledWith('al1', 'resolved', 'agent', ['open'])
    expect(s.ai.at(-1)?.state).toBe('off')
    await run(10 * 60_000)
    expect(s.driver.pause).not.toHaveBeenCalled()
    s.w.stop()
  })

  it('queda curta (< 2 min) mantém o alerta', async () => {
    const s = setup()
    s.w.start()
    await run(INTERVAL * 3)
    s.t.state = 'offline'
    await run(INTERVAL * 4)
    s.t.state = 'printing'
    await run(INTERVAL * 2)
    expect(s.alerts.mark).not.toHaveBeenCalledWith('al1', 'resolved', 'agent', ['open'])
    expect(s.ai.at(-1)?.state).toBe('alert')
    s.w.stop()
  })

  it('auto-pause que desiste porque já não imprime resolve o alerta', async () => {
    const s = setup({ autoPauseMin: 5.1 }) // timer em 45 s + 306 s = 351 s, entre dois ciclos
    s.w.start()
    await run(INTERVAL * 3)
    await run(301_000) // t = 346 s
    s.t.state = 'idle'
    await run(6_000) // timer dispara antes do ciclo de 360 s
    expect(s.driver.pause).not.toHaveBeenCalled()
    expect(s.alerts.mark).toHaveBeenCalledWith('al1', 'resolved', 'agent', ['open'])
    s.w.stop()
  })

  it('ao iniciar: resolve abertos de >2 h e de impressão anterior; adota o da impressão atual', async () => {
    const s = setup({ score: 0.05, startedAgoMs: 30 * 60_000 })
    const n = Date.now()
    s.t.openRows = [
      { id: 'velho', createdAt: n - 3 * 3600_000 },
      { id: 'anterior', createdAt: n - 40 * 60_000 },
      { id: 'atual', createdAt: n - 5 * 60_000 },
    ]
    s.w.start()
    await run(INTERVAL * 2)
    expect(s.alerts.mark).toHaveBeenCalledWith('velho', 'resolved', 'agent', ['open'])
    expect(s.alerts.mark).toHaveBeenCalledWith('anterior', 'resolved', 'agent', ['open'])
    expect(s.alerts.mark).not.toHaveBeenCalledWith('atual', 'resolved', 'agent', ['open'])
    expect(s.alerts.listOpen).toHaveBeenCalledTimes(1)
    s.t.state = 'finished'
    await run(INTERVAL)
    expect(s.alerts.mark).toHaveBeenCalledWith('atual', 'resolved', 'agent', ['open', 'ignored'])
    s.w.stop()
  })

  it('ao iniciar com a impressora ociosa: resolve todos os abertos', async () => {
    const s = setup()
    s.t.state = 'idle'
    s.t.openRows = [{ id: 'a', createdAt: Date.now() - 60_000 }]
    s.w.start()
    await run(INTERVAL)
    expect(s.alerts.mark).toHaveBeenCalledWith('a', 'resolved', 'agent', ['open'])
    s.w.stop()
  })

  it('listagem falhou (null): tenta de novo no ciclo seguinte', async () => {
    const s = setup({ score: 0.05 })
    s.t.openRows = null
    s.w.start()
    await run(INTERVAL)
    expect(s.alerts.listOpen).toHaveBeenCalledTimes(1)
    s.t.openRows = [{ id: 'velho', createdAt: Date.now() - 3 * 3600_000 }]
    await run(INTERVAL)
    expect(s.alerts.listOpen).toHaveBeenCalledTimes(2)
    expect(s.alerts.mark).toHaveBeenCalledWith('velho', 'resolved', 'agent', ['open'])
    await run(INTERVAL * 3)
    expect(s.alerts.listOpen).toHaveBeenCalledTimes(2)
    s.w.stop()
  })
})

describe('watcher: tempo', () => {
  it('detect() travado: passa de 30 s, publica error, recicla o detector e o ciclo seguinte roda', async () => {
    const s = setup({ score: 0.05 })
    s.detect.mockImplementationOnce(() => new Promise(() => {}))
    s.w.start()
    await run(INTERVAL + 29_000)
    expect(s.recycle).not.toHaveBeenCalled()
    await run(2_000)
    expect(s.recycle).toHaveBeenCalledTimes(1)
    expect(s.ai).toContainEqual({ state: 'error', score: null })
    expect(s.log.warn).toHaveBeenCalledWith(expect.stringContaining('passou de 30 s'))
    await run(INTERVAL * 2)
    expect(s.detect.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(s.ai.at(-1)?.state).toBe('watching')
    s.w.stop()
  })

  it('prazo da pausa automática conta desde a criação do alerta, não desde o fim do envio', async () => {
    const s = setup()
    s.t.openDelay = 60_000
    s.w.start()
    await run(INTERVAL * 3) // trigger em 45 s; open leva 60 s
    await run(60_000)
    expect(s.alerts.open).toHaveBeenCalledTimes(1)
    await run(5 * 60_000 - 60_000 - 2_000) // t = 45 s + 5 min - 2 s
    expect(s.driver.pause).not.toHaveBeenCalled()
    await run(4_000)
    expect(s.driver.pause).toHaveBeenCalledTimes(1)
    s.w.stop()
  })
})
