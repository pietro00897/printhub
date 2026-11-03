import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAiSettings } from './aiSettings'
import { createWatcher } from './watcher'
import type { AlertStatus } from '../cloud'
import type { Capability, PrinterStatus } from '../printers/types'

const frame = 15_000
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const deferred = <T>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => { resolve = r })
  return { promise, resolve }
}

async function setup(absent = false) {
  const t = {
    config: { enabled: true, sensitivity: 'media', autoPauseMin: 5.1 }, offline: false, absent,
    state: 'printing' as PrinterStatus['state'], fileName: 'a.gcode' as string | null,
    startedAt: (Date.now() - 600_000) as number | null, score: 0.9, alert: 'open' as AlertStatus | null,
  }
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const cloud = { fetchRecords: vi.fn(async (kind: string) => {
    if (t.offline) throw new Error('offline simulado')
    return kind === 'printers' && !t.absent ? [{ id: 'p1', data: { name: 'Simulada', ai: { ...t.config } } }] : []
  }) }
  const settings = createAiSettings({ cloud, log })
  await settings.refresh()
  const current = (): PrinterStatus => ({ state: t.state, fileName: t.fileName, progress: 0.5, elapsedS: 600, remainingS: 600, nozzle: 200, nozzleTarget: 200, bed: 60, bedTarget: 60, light: null, message: null })
  const driver = { capabilities: ['pause', 'camera'] as Capability[], status: vi.fn(async () => current()), snapshot: vi.fn(async () => Buffer.from('foto simulada')), pause: vi.fn(async () => {}) }
  const monitor = { statusOf: () => current(), printStartedAt: () => t.startedAt, executionIdentity: () => t.startedAt === null || !t.fileName ? null : ({ generation: 1, startedAt: t.startedAt, fileName: t.fileName }), confirmExecution: () => true, setAi: vi.fn() }
  let ids = 0
  const alerts = {
    open: vi.fn(async () => ({ id: `a${++ids}` })), status: vi.fn(async () => t.alert),
    mark: vi.fn(async (_id: string, status: AlertStatus) => { t.alert = status }),
    notifyAutoPaused: vi.fn(), listOpen: vi.fn(async () => []), flush: vi.fn(async () => {}),
  }
  const detect = vi.fn(async () => ({ score: t.score, detections: [] }))
  const w = createWatcher({ printerId: 'p1', driver, monitor, settings, alerts, detector: async () => ({ detect }), log, intervalMs: frame })
  const open = async () => { w.start(); await advance(frame * 3); expect(alerts.open).toHaveBeenCalledTimes(1) }
  return { t, cloud, settings, driver, monitor, alerts, detect, w, open, log }
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-02T12:00:00Z')) })
afterEach(() => vi.useRealTimers())

describe('autorização vigente da pausa automática', () => {
  it('T01/S01: revogação efetiva para só avisar invalida o timer', async () => {
    const s = await setup(); s.t.config.autoPauseMin = 5; await s.settings.refresh(); await s.open()
    s.t.config.autoPauseMin = 0; await s.settings.refresh(); await advance(301_000)
    expect(s.driver.pause).not.toHaveBeenCalled(); s.w.stop()
  })
  it('T02: IA desabilitada antes do callback, sem esperar outro frame', async () => {
    const s = await setup(); await s.open(); await advance(305_000)
    s.t.config.enabled = false; await s.settings.refresh(); await advance(1_001)
    expect(s.driver.pause).not.toHaveBeenCalled(); s.w.stop()
  })
  it.each(['resolved', 'ignored', null] as const)('T03/T07: alerta %s não autoriza pausa', async (status) => {
    const s = await setup(); await s.open(); await advance(305_000); s.t.alert = status; await advance(1_001)
    expect(s.driver.pause).not.toHaveBeenCalled(); s.w.stop()
  })
  it.each(['file', 'start', 'unknown'] as const)('T04: identidade %s diferente antes do callback', async (change) => {
    const s = await setup(); await s.open(); await advance(305_000)
    if (change === 'file') s.t.fileName = 'outra.gcode'
    if (change === 'start') s.t.startedAt = Date.now()
    if (change === 'unknown') s.t.startedAt = null
    await advance(1_001); expect(s.driver.pause).not.toHaveBeenCalled(); s.w.stop()
  })
  it('T05: autorização explícita vigente pausa uma única vez', async () => {
    const s = await setup(); await s.open(); await advance(306_001)
    expect(s.driver.pause).toHaveBeenCalledTimes(1)
    expect(s.alerts.mark).toHaveBeenCalledWith('a1', 'auto_paused', 'agent', ['open']); s.w.stop()
  })
  it('T06: capacidade de pausa retirada invalida a ação pendente', async () => {
    const s = await setup(); await s.open(); s.driver.capabilities.splice(0, 1); await advance(306_001)
    expect(s.driver.pause).not.toHaveBeenCalled(); s.w.stop()
  })
  it('T07: configuração ausente mantém avisos sem autorizar pausa', async () => {
    const s = await setup(true); await s.open(); await advance(10 * 60_000)
    expect(s.driver.pause).not.toHaveBeenCalled(); s.w.stop()
  })
  it('T07: erro de leitura não transforma cache em autorização física', async () => {
    const s = await setup(); await s.open(); s.t.offline = true; await advance(306_001)
    expect(s.driver.pause).not.toHaveBeenCalled(); s.w.stop()
  })
  it('T08: relê revogação já persistida mesmo sem refresh periódico', async () => {
    const s = await setup(); await s.open(); s.t.config.autoPauseMin = 0; await advance(306_001)
    expect(s.driver.pause).not.toHaveBeenCalled(); s.w.stop()
  })
  it('T08: revogação enquanto status do alerta está em voo', async () => {
    const s = await setup(); await s.open(); await advance(305_000)
    const gate = deferred<AlertStatus | null>(); s.alerts.status.mockImplementation(() => gate.promise)
    await advance(1_000); s.t.config.autoPauseMin = 0; await s.settings.refresh(); gate.resolve('open'); await advance(1)
    expect(s.driver.pause).not.toHaveBeenCalled(); s.w.stop()
  })
  it('T08: troca da impressão durante leitura fresca do driver', async () => {
    const s = await setup(); await s.open(); await advance(305_000)
    const gate = deferred<PrinterStatus>(); s.driver.status.mockImplementation(() => gate.promise)
    await advance(1_000); s.t.fileName = 'nova.gcode'
    gate.resolve(s.monitor.statusOf()); await advance(1)
    expect(s.driver.pause).not.toHaveBeenCalled(); s.w.stop()
  })
  it('T08: alerta encerrado durante leitura do driver é revalidado', async () => {
    const s = await setup(); await s.open(); await advance(305_000)
    const gate = deferred<PrinterStatus>(); s.driver.status.mockImplementation(() => gate.promise)
    await advance(1_000); s.t.alert = 'resolved'; gate.resolve(s.monitor.statusOf()); await advance(1)
    expect(s.driver.pause).not.toHaveBeenCalled(); s.w.stop()
  })
  it('T09: revogar e reativar não ressuscita autorização do alerta antigo', async () => {
    const s = await setup(); await s.open(); s.t.config.autoPauseMin = 0; await s.settings.refresh()
    s.t.config.autoPauseMin = 5.1; await s.settings.refresh(); await advance(306_001)
    expect(s.driver.pause).not.toHaveBeenCalled(); s.w.stop()
  })
  it('T09: abertura atrasada não é adotada após stop/start', async () => {
    const s = await setup(); const gate = deferred<{ id: string }>(); s.alerts.open.mockImplementationOnce(() => gate.promise)
    s.w.start(); await advance(frame * 3); s.w.stop(); s.w.start(); s.t.config.autoPauseMin = 0; await s.settings.refresh()
    gate.resolve({ id: 'antigo' }); await advance(400_000)
    expect(s.driver.pause).not.toHaveBeenCalled(); s.w.stop()
  })
  it('T09: reinício não reabre uma pausa manual antiga que estava aguardando confirmação', async () => {
    const s = await setup(); await s.open(); s.t.alert = 'paused'; await advance(frame)
    s.w.stop(); s.t.score = 0; s.w.start(); await advance(90_000)
    expect(s.alerts.mark).not.toHaveBeenCalledWith('a1', 'open', 'agent', ['paused'])
    expect(s.driver.pause).not.toHaveBeenCalled(); s.w.stop()
  })
  it('T05/T08: dois watchers com configuração compartilhada mantêm ambas as pausas legítimas', async () => {
    const s = await setup()
    const rows = ['p1', 'p2'].map((id) => ({ id, data: { name: id, ai: { ...s.t.config } } }))
    s.cloud.fetchRecords.mockImplementation(async (kind) => kind === 'printers' ? rows : [])
    await s.settings.refresh()
    const secondStatus = (): PrinterStatus => ({ ...s.monitor.statusOf(), fileName: 'b.gcode' })
    const driver = { ...s.driver, status: vi.fn(async () => secondStatus()), pause: vi.fn(async () => {}) }
    const alerts = { ...s.alerts, open: vi.fn(async () => ({ id: 'b1' })), status: vi.fn(async () => 'open' as const), mark: vi.fn(async () => {}) }
    const second = createWatcher({ printerId: 'p2', driver, monitor: { ...s.monitor, statusOf: secondStatus, executionIdentity: () => ({ generation: 1, startedAt: s.t.startedAt!, fileName: 'b.gcode' }) }, settings: s.settings, alerts, detector: async () => ({ detect: s.detect }), log: s.log, intervalMs: frame })
    second.start(); await s.open()
    const releases: Array<(value: typeof rows) => void> = []
    s.cloud.fetchRecords.mockImplementation((kind) => kind === 'printers' ? new Promise((r) => releases.push(r)) : Promise.resolve([]))
    await advance(306_001)
    expect(releases).toHaveLength(2)
    releases.forEach((r) => r(rows)); await advance(0)
    expect(s.driver.pause).toHaveBeenCalledTimes(1)
    expect(driver.pause).toHaveBeenCalledTimes(1)
    s.w.stop(); second.stop()
  })
  it('T04/T05: novo arquivo encerra o alerta antigo e permite novo ciclo legítimo', async () => {
    const s = await setup(); await s.open(); s.t.fileName = 'b.gcode'
    await advance(frame * 3)
    expect(s.alerts.mark).toHaveBeenCalledWith('a1', 'resolved', 'agent', ['open', 'ignored'])
    expect(s.alerts.open).toHaveBeenCalledTimes(2)
    expect(s.alerts.open).toHaveBeenLastCalledWith(expect.objectContaining({ fileName: 'b.gcode' }))
    expect(s.driver.pause).not.toHaveBeenCalled(); s.w.stop()
  })
})
