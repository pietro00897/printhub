import type { Logger } from '../log'
import type { PrinterDriver } from '../printers/driver'
import type { Monitor } from '../printers/monitor'
import type { AiSettings } from './aiSettings'
import type { Alerts } from './alerts'
import type { Detector } from './detector'
import { createScorer } from './scorer'

export interface WatcherDeps {
  printerId: string
  driver: Pick<PrinterDriver, 'snapshot' | 'pause' | 'capabilities'>
  monitor: Pick<Monitor, 'statusOf' | 'printStartedAt' | 'setAi'>
  settings: Pick<AiSettings, 'printer' | 'known'>
  alerts: Alerts
  /** null = modelo indisponível (estado `error`). */
  detector: () => Promise<Pick<Detector, 'detect'> | null>
  log: Pick<Logger, 'info' | 'warn' | 'error'>
  intervalMs: number
  now?: () => number
  /** Chamado quando uma inferência estoura o tempo: quem fornece o detector deve descartar/recriar a sessão. */
  recycleDetector?: () => void
  /** Padrão: 30 s. */
  detectTimeoutMs?: number
}

export interface Watcher {
  start(): void
  stop(): void
}

const AUTO_PAUSE_KEEP = 0.7
/** Offline por mais que isso durante um alerta: o alerta não vale mais. */
export const OFFLINE_RESOLVE_MS = 2 * 60_000
/** Depois de `paused` no alerta, a impressora precisa pausar em até este tempo. */
export const PAUSE_VERIFY_MS = 60_000
/** Alerta `open` mais velho que isto é órfão (igual ao TTL dos botões do ntfy). */
export const STALE_ALERT_MS = 2 * 60 * 60_000
export const DETECT_TIMEOUT_MS = 30_000
class DetectTimeout extends Error {}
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
  /** A impressão foi pausada (observado): ao voltar a imprimir, o aquecimento de 90 s recomeça. */
  let pausedSeen = false
  let resumedAt: number | null = null
  /** Alerta marcado `paused` (app/ntfy) e a impressora ainda não pausou. */
  let pendingPause: { id: string; at: number } | null = null
  let offlineSince: number | null = null
  let swept = false
  let trackedStart: number | null = null
  let warnedUnknown = false

  const publish = (state: 'off' | 'warming' | 'watching' | 'alert' | 'error', score: number | null = null): void =>
    monitor.setAi(printerId, { state, score })

  /** Pausa observada: o score antigo não vale e, ao retomar, o aquecimento recomeça. */
  function observePause(): void {
    scorer.reset()
    pausedSeen = true
  }

  /** Impressora sem a capability `pause` (ex.: AD5X só leitura): sem pausa automática nem botão de pausa. */
  const canPause = deps.driver.capabilities.includes('pause')
  const autoPauseMin = (min: number): number => (canPause ? min : 0)

  function armAutoPause(id: string, deadline: number, autoPauseMin: number): void {
    if (autoPauseMin <= 0 || open?.id !== id) return
    open.timer = setTimeout(() => void onAutoPause(id), Math.max(0, deadline - now()))
  }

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
        await alerts.mark(id, 'resolved', 'agent', ['open'])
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
      observePause()
      log.info(`${name}: pausada automaticamente pela IA.`)
      await alerts.mark(id, 'auto_paused', 'agent', ['open'])
      alerts.notifyAutoPaused(name)
    } catch (e) {
      log.error(`Pausa automática de ${printerId}: ${msg(e)}`)
    }
  }

  async function openAlert(jpeg: Buffer, score: number): Promise<void> {
    const cfg = deps.settings.printer(printerId)
    const fileName = monitor.statusOf(printerId)?.fileName ?? null
    // marca já, para um segundo trigger durante o upload não abrir outro alerta
    open = { id: '', timer: null }
    // o prazo da pausa automática conta desde aqui, não desde o fim do upload/envio
    const createdAt = now()
    let id: string
    try {
      ;({ id } = await alerts.open({ printerId, printerName: cfg.name, fileName, score, jpeg, autoPauseMin: autoPauseMin(cfg.autoPauseMin), canPause }))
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
    armAutoPause(id, createdAt + cfg.autoPauseMin * 60_000, autoPauseMin(cfg.autoPauseMin))
  }

  async function pollOpen(): Promise<void> {
    if (!open || open.id === '') return
    const id = open.id
    const s = await alerts.status(id)
    if (open?.id !== id || s === null || s === 'open') return
    if (s === 'ignored') scorer.ignore()
    if (s === 'paused') {
      // a pausa é um job; confere em PAUSE_VERIFY_MS se a impressora pausou de fato
      pendingPause = { id, at: now() }
      scorer.reset()
    }
    if (s === 'auto_paused') observePause()
    clearOpen()
  }

  /** A pausa pedida (ntfy/app) não aconteceu: reabre o alerta, que passa a depender do app. */
  async function reopenAfterFailedPause(p: { id: string; at: number }): Promise<void> {
    pendingPause = null
    const cfg = deps.settings.printer(printerId)
    log.warn(`${cfg.name}: a pausa pedida pelo alerta não aconteceu em ${PAUSE_VERIFY_MS / 1000} s. Reabri o alerta.`)
    await alerts.mark(p.id, 'open', 'agent', ['paused'])
    if (stopped || open) return
    open = { id: p.id, timer: null }
    armAutoPause(p.id, now() + cfg.autoPauseMin * 60_000, autoPauseMin(cfg.autoPauseMin))
  }

  /** Alertas `open` que ficaram para trás (queda do agente, impressão anterior). Roda uma vez, com a nuvem acessível. */
  async function sweepStale(state: string): Promise<void> {
    const rows = await alerts.listOpen(printerId)
    if (rows === null) return // tenta de novo no próximo ciclo
    swept = true
    const active = state === 'printing' || state === 'paused'
    const startedAt = monitor.printStartedAt(printerId)
    const keep: Array<{ id: string; createdAt: number }> = []
    for (const r of rows) {
      if (r.id === open?.id || r.id === lastAlertId) continue
      const stale = !active || now() - r.createdAt > STALE_ALERT_MS || (startedAt !== null && r.createdAt < startedAt)
      if (stale) await alerts.mark(r.id, 'resolved', 'agent', ['open'])
      else keep.push(r)
    }
    if (keep.length === 0) return
    // o alerta da impressão em curso (agente reiniciado): o fim da impressão o resolve
    keep.sort((a, b) => b.createdAt - a.createdAt)
    lastAlertId ??= keep[0]!.id
    for (const r of keep) if (r.id !== lastAlertId) await alerts.mark(r.id, 'resolved', 'agent', ['open'])
  }

  async function onOffline(): Promise<void> {
    offlineSince ??= now()
    if (now() - offlineSince <= OFFLINE_RESOLVE_MS) return
    const id = open?.id || pendingPause?.id || null
    if (!id) return
    clearOpen()
    pendingPause = null
    log.info(`${deps.settings.printer(printerId).name}: ficou offline durante um alerta; encerrei o alerta.`)
    await alerts.mark(id, 'resolved', 'agent', ['open'])
  }

  async function detectWithTimeout(d: Pick<Detector, 'detect'>, jpeg: Buffer): Promise<{ score: number }> {
    const ms = deps.detectTimeoutMs ?? DETECT_TIMEOUT_MS
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new DetectTimeout()), ms)
    })
    try {
      return await Promise.race([d.detect(jpeg), timeout])
    } catch (e) {
      if (e instanceof DetectTimeout) {
        deps.recycleDetector?.()
        throw new Error(`a inferência passou de ${Math.round(ms / 1000)} s; reiniciei o detector`)
      }
      throw e
    } finally {
      clearTimeout(timer)
    }
  }

  async function endPrint(): Promise<void> {
    clearOpen()
    const id = lastAlertId
    lastAlertId = null
    firstSeen = null
    trackedStart = null
    resumedAt = null
    pausedSeen = false
    pendingPause = null
    offlineSince = null
    scorer.reset()
    if (id) await alerts.mark(id, 'resolved', 'agent', ['open', 'ignored'])
  }

  async function tick(): Promise<void> {
    if (!deps.settings.known()) {
      // sem configuração (nuvem e disco falharam desde o início): sem monitorar nem pausar
      publish('off')
      if (!warnedUnknown) log.warn('IA: configurações ainda não carregadas (nuvem e disco indisponíveis). Não vou monitorar nem pausar até carregar.')
      warnedUnknown = true
      return
    }
    warnedUnknown = false
    const cfg = deps.settings.printer(printerId)
    const state = monitor.statusOf(printerId)?.state ?? null
    if (!swept && state !== null && state !== 'offline') await sweepStale(state)
    if (!cfg.enabled) {
      publish('off')
      if (lastAlertId || firstSeen !== null) await endPrint()
      return
    }
    if (state === 'offline') {
      publish('off')
      await onOffline()
      return
    }
    offlineSince = null
    if (state === null) {
      publish('off')
      return
    }
    if (state !== 'printing' && state !== 'paused') {
      publish('off')
      if (lastAlertId || firstSeen !== null) await endPrint()
      return
    }
    const monStart = monitor.printStartedAt(printerId)
    // outra impressão sem passar por um estado ocioso: o alerta e o aquecimento da anterior não valem
    if (monStart !== null && trackedStart !== null && monStart !== trackedStart) await endPrint()
    if (monStart !== null) trackedStart = monStart
    const startedAt = monStart ?? (firstSeen ??= now())
    firstSeen ??= startedAt
    scorer.setSensitivity(cfg.sensitivity)
    await pollOpen()
    if (state === 'paused') {
      pendingPause = null
      observePause()
      publish(open ? 'alert' : 'watching', scorer.smoothed)
      return
    }
    if (pendingPause) {
      if (now() - pendingPause.at < PAUSE_VERIFY_MS) {
        publish('watching', scorer.smoothed)
        return
      }
      await reopenAfterFailedPause(pendingPause)
      pausedSeen = false // a pausa não aconteceu: nada a aquecer
    }
    if (pausedSeen) {
      // voltou a imprimir depois de uma pausa: aquecimento de novo a partir daqui
      pausedSeen = false
      resumedAt = now()
      scorer.reset()
    }

    const detector = await deps.detector()
    if (!detector) {
      publish('error')
      return
    }
    const jpeg = await deps.driver.snapshot()
    const base = Math.max(startedAt, resumedAt ?? 0)
    if (!jpeg) {
      publish(open ? 'alert' : scorer.warming(now() - base) ? 'warming' : 'watching', scorer.smoothed)
      return
    }
    const { score } = await detectWithTimeout(detector, jpeg)
    // a impressão pode ter acabado durante a inferência
    if (stopped || monitor.statusOf(printerId)?.state !== 'printing') return
    const t = now() - base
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
