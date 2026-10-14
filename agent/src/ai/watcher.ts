import type { Logger } from '../log'
import type { PrinterDriver } from '../printers/driver'
import type { Monitor } from '../printers/monitor'
import type { AiSettings } from './aiSettings'
import type { Alerts } from './alerts'
import type { Detector } from './detector'
import { createScorer } from './scorer'

export interface WatcherDeps {
  printerId: string
  driver: Pick<PrinterDriver, 'snapshot' | 'pause'>
  monitor: Pick<Monitor, 'statusOf' | 'printStartedAt' | 'setAi'>
  settings: Pick<AiSettings, 'printer'>
  alerts: Alerts
  /** null = modelo indisponível (estado `error`). */
  detector: () => Promise<Pick<Detector, 'detect'> | null>
  log: Pick<Logger, 'info' | 'warn' | 'error'>
  intervalMs: number
  now?: () => number
}

export interface Watcher {
  start(): void
  stop(): void
}

const AUTO_PAUSE_KEEP = 0.7
const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e))

export function createWatcher(deps: WatcherDeps): Watcher {
  const { printerId, monitor, alerts, log } = deps
  const now = deps.now ?? Date.now
  const scorer = createScorer()
  let timer: ReturnType<typeof setInterval> | null = null
  let busy = false
  let firstSeen: number | null = null
  /** Último alerta desta impressão (resolvido no fim dela). */
  let lastAlertId: string | null = null
  /** Alerta aguardando resposta. */
  let open: { id: string; timer: ReturnType<typeof setTimeout> | null } | null = null
  let stopped = true

  const publish = (state: 'off' | 'warming' | 'watching' | 'alert' | 'error', score: number | null = null): void =>
    monitor.setAi(printerId, { state, score })

  function clearOpen(): void {
    if (open?.timer) clearTimeout(open.timer)
    open = null
  }

  async function onAutoPause(id: string): Promise<void> {
    if (stopped || open?.id !== id) return
    const name = deps.settings.printer(printerId).name
    try {
      if (monitor.statusOf(printerId)?.state !== 'printing') {
        clearOpen()
        return
      }
      const cloudStatus = await alerts.status(id)
      if (open?.id !== id) return
      if (cloudStatus !== null && cloudStatus !== 'open') {
        // alguém respondeu (app/ntfy); o poll do ciclo trata ignored/paused
        if (cloudStatus === 'ignored') scorer.ignore()
        clearOpen()
        return
      }
      if (scorer.smoothed < scorer.threshold * AUTO_PAUSE_KEEP) {
        log.info(`${name}: o score caiu, não vou pausar.`)
        clearOpen()
        await alerts.mark(id, 'resolved', 'agent', ['open'])
        return
      }
      try {
        await deps.driver.pause()
      } catch (e) {
        log.warn(`${name}: não consegui pausar automaticamente: ${msg(e)}`)
        return
      }
      clearOpen()
      log.info(`${name}: pausada automaticamente pela IA.`)
      await alerts.mark(id, 'auto_paused', 'agent', ['open'])
      await alerts.notifyAutoPaused(name)
    } catch (e) {
      log.error(`Pausa automática de ${printerId}: ${msg(e)}`)
    }
  }

  async function openAlert(jpeg: Buffer, score: number): Promise<void> {
    const cfg = deps.settings.printer(printerId)
    const fileName = monitor.statusOf(printerId)?.fileName ?? null
    // marca já, para um segundo trigger durante o upload não abrir outro alerta
    open = { id: '', timer: null }
    let id: string
    try {
      ;({ id } = await alerts.open({ printerId, printerName: cfg.name, fileName, score, jpeg, autoPauseMin: cfg.autoPauseMin }))
    } catch (e) {
      open = null
      throw e
    }
    if (stopped) {
      open = null
      return
    }
    lastAlertId = id
    open = { id, timer: null }
    if (cfg.autoPauseMin > 0) open.timer = setTimeout(() => void onAutoPause(id), cfg.autoPauseMin * 60_000)
  }

  async function pollOpen(): Promise<void> {
    if (!open || open.id === '') return
    const id = open.id
    const s = await alerts.status(id)
    if (open?.id !== id || s === null || s === 'open') return
    if (s === 'ignored') scorer.ignore()
    clearOpen()
  }

  async function endPrint(): Promise<void> {
    clearOpen()
    const id = lastAlertId
    lastAlertId = null
    firstSeen = null
    scorer.reset()
    if (id) await alerts.mark(id, 'resolved', 'agent', ['open', 'ignored'])
  }

  async function tick(): Promise<void> {
    const cfg = deps.settings.printer(printerId)
    const state = monitor.statusOf(printerId)?.state ?? null
    if (!cfg.enabled) {
      publish('off')
      if (lastAlertId || firstSeen !== null) await endPrint()
      return
    }
    if (state === 'offline' || state === null) {
      publish('off')
      return
    }
    if (state !== 'printing' && state !== 'paused') {
      publish('off')
      if (lastAlertId || firstSeen !== null) await endPrint()
      return
    }
    const startedAt = monitor.printStartedAt(printerId) ?? (firstSeen ??= now())
    firstSeen ??= startedAt
    scorer.setSensitivity(cfg.sensitivity)
    await pollOpen()
    if (state === 'paused') {
      publish(open ? 'alert' : 'watching', scorer.smoothed)
      return
    }

    const detector = await deps.detector()
    if (!detector) {
      publish('error')
      return
    }
    const jpeg = await deps.driver.snapshot()
    if (!jpeg) {
      publish(open ? 'alert' : scorer.warming(now() - startedAt) ? 'warming' : 'watching', scorer.smoothed)
      return
    }
    const { score } = await detector.detect(jpeg)
    // a impressão pode ter acabado durante a inferência
    if (stopped || monitor.statusOf(printerId)?.state !== 'printing') return
    const t = now() - startedAt
    const r = scorer.push(score, t)
    if (r.trigger && !open) await openAlert(jpeg, r.smoothed)
    publish(open ? 'alert' : scorer.warming(t) ? 'warming' : 'watching', r.smoothed)
  }

  return {
    start() {
      if (timer) return
      stopped = false
      timer = setInterval(() => {
        // inferência/snapshot lentos: pula o ciclo, sem acumular
        if (busy) return
        busy = true
        void tick()
          .catch((e: unknown) => {
            log.warn(`IA de ${printerId}: ${msg(e)}`)
            publish('error')
          })
          .finally(() => {
            busy = false
          })
      }, deps.intervalMs)
    },
    stop() {
      stopped = true
      if (timer) clearInterval(timer)
      timer = null
      clearOpen()
    },
  }
}
