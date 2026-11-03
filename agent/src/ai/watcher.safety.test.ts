import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createWatcher } from './watcher'
import { createAiSettings } from './aiSettings'
import { createMonitor } from '../printers/monitor'
import type { PrinterStatus, Capability } from '../printers/types'
import type { AlertStatus } from '../cloud'

const frame = 15_000
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const cleanups: Array<() => void> = []
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-03T12:00:00Z')) })
afterEach(() => { cleanups.splice(0).forEach((f) => f()); vi.restoreAllMocks(); vi.useRealTimers() })
const deferred = <T>() => { let resolve!: (value: T) => void; const promise = new Promise<T>((r) => { resolve = r }); return { promise, resolve } }

async function setup(minutes = 5) {
 const t = { elapsed: 100, file: 'a.gcode', state: 'printing' as PrinterStatus['state'], minutes }
 const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
 const settings = createAiSettings({ cloud: { fetchRecords: async (kind) => kind === 'printers' ? [{ id: 'p', data: { ai: { enabled: true, autoPauseMin: t.minutes } } }] : [] }, log })
 await settings.refresh()
 const status = (): PrinterStatus => ({ state: t.state, fileName: t.file, elapsedS: t.elapsed, remainingS: null, progress: .3, nozzle: 200, nozzleTarget: 200, bed: 60, bedTarget: 60, light: null, message: null })
 const driver = { capabilities: ['pause','camera'] as Capability[], status: vi.fn(async () => status()), pause: vi.fn(async () => {}), snapshot: vi.fn(async () => Buffer.from('mock')) }
 const monitor = createMonitor({ printers: [{ printerId: 'p', driver }], cloud: { upsertPrinterStatus: vi.fn(async () => {}) }, history: { record: vi.fn(async () => {}) }, log })
 const rows = new Map<string, AlertStatus>()
 let sequence = 0
 const alerts = { open: vi.fn(async () => { const id = `a${++sequence}`; rows.set(id,'open'); return { id } }), status: vi.fn(async (id: string): Promise<AlertStatus | null> => rows.get(id) ?? null), mark: vi.fn(async (id: string, state: AlertStatus) => { rows.set(id,state) }), listOpen: vi.fn(async () => []), notifyAutoPaused: vi.fn(), flush: vi.fn(async () => {}) }
 const watcher = createWatcher({ printerId: 'p', driver, monitor, settings, alerts, detector: async () => ({ detect: async () => ({ score: .9, detections: [] }) }), log, intervalMs: frame })
 cleanups.push(() => { watcher.stop(); monitor.stop(); settings.stop() })
 const open = async () => { monitor.start(); await advance(0); watcher.start(); for (const elapsed of [115,130,145]) { t.elapsed = elapsed; await advance(frame) }; expect(alerts.open).toHaveBeenCalledTimes(1) }
 return { t, driver, monitor, watcher, settings, alerts, rows, open, status }
}

it('REV-A: 145s, reset observado zero, nova execução 285s não herda o alerta', async () => {
 const s = await setup(); await s.open()
 for (let step=0; step<20; step++) { s.t.elapsed = step*15; await advance(frame) }
 expect(s.driver.pause).not.toHaveBeenCalled()
 expect(s.rows.get('a1')).toBe('resolved')
})
it('REV-A: monitor observa reset entre frames e a execução recupera tempo antes do watcher', async () => {
 const s = await setup(); await s.open(); s.t.elapsed = 0; await advance(5000); s.t.elapsed = 200; await advance(10_000)
 await advance(285_000)
 expect(s.driver.pause).not.toHaveBeenCalled()
 expect(s.rows.get('a1')).toBe('resolved')
})
it('REV-A2: oscilação de meio segundo não elimina uma pausa legítima', async () => {
 const s = await setup(); await s.open(); s.t.elapsed = 144.5; await advance(300_000)
 expect(s.driver.pause).toHaveBeenCalledTimes(1)
})
it.each([40000,121,120.001,Infinity,NaN,-1])('REV-B: prazo fora do domínio %s não antecipa pausa', async (minutes) => {
 const s = await setup(minutes); const timer = vi.spyOn(globalThis,'setTimeout'); await s.open(); await advance(1)
 expect(s.driver.pause).not.toHaveBeenCalled()
 expect(timer.mock.calls.some(([,delay]) => typeof delay === 'number' && delay > 2147483647)).toBe(false)
})
it('REV-B2: callback antecipado revalida deadline; duplicação não duplica a pausa', async () => {
 const s = await setup(); const timer = vi.spyOn(globalThis,'setTimeout'); await s.open()
 const callback = timer.mock.calls.find(([,delay]) => delay === 300000)?.[0]
 expect(typeof callback).toBe('function')
 if (typeof callback !== 'function') throw new Error('timer não registrado')
 callback(); await advance(0)
 expect(s.driver.pause).not.toHaveBeenCalled()
 await advance(300_000)
 expect(s.driver.pause).toHaveBeenCalledTimes(1)
})
it('REV-C: prazo de 121 minutos e alerta antigo nunca autorizam pausa', async () => {
 const s = await setup(121); await s.open(); await advance(121*60000+1)
 expect(s.driver.pause).not.toHaveBeenCalled()
 expect(s.rows.get('a1')).toBe('resolved')
})
it.each([[-1,1],[0,1],[1,0]])('REV-C2: resposta remota em TTL %+d ms permite %d pausas', async (offset,want) => {
 const s = await setup(); await s.open(); const gate = deferred<AlertStatus | null>()
 s.alerts.status.mockImplementation(() => gate.promise)
 await advance(2*60*60_000+offset)
 gate.resolve('open'); await advance(0)
 expect(s.driver.pause).toHaveBeenCalledTimes(want)
})
it('REV-C2: prazo no limite de 120 minutos é válido sem exceder o timer nativo', async () => {
 const s = await setup(120); await s.open(); await advance(120*60000-1)
 expect(s.driver.pause).not.toHaveBeenCalled(); await advance(1)
 expect(s.driver.pause).toHaveBeenCalledTimes(1)
})
