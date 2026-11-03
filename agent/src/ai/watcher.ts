import { ALERT_TTL_MS, validAutoPauseMin } from '../../../shared/aiPolicy'
import type { Logger } from '../log'
import type { PrinterDriver } from '../printers/driver'
import type { Monitor } from '../printers/monitor'
import type { AiSettings } from './aiSettings'
import type { Alerts } from './alerts'
import type { Detector } from './detector'
import { createScorer } from './scorer'

export interface WatcherDeps {
  printerId: string
  driver: Pick<PrinterDriver, 'snapshot' | 'pause' | 'capabilities' | 'status'>
  monitor: Pick<Monitor, 'statusOf' | 'printStartedAt' | 'setAi' | 'executionIdentity' | 'confirmExecution'>
  settings: Pick<AiSettings, 'printer' | 'known' | 'refresh' | 'pauseAuthorization'>
  alerts: Alerts
  /** null = modelo indisponível (estado `error`). */
  detector: () => Promise<Pick<Detector, 'detect'> | null>
  log: Pick<Logger, 'info' | 'warn' | 'error'>
  intervalMs: number
  now?: () => number
  /** Durações de autorização não dependem de ajustes do relógio civil. */
  monotonicNow?: () => number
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
export const STALE_ALERT_MS = ALERT_TTL_MS
export const DETECT_TIMEOUT_MS = 30_000
class DetectTimeout extends Error {}
const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e))

interface PrintIdentity {
  generation: number
  startedAt: number
  fileName: string
}
interface PendingAlert {
  id: string
  timer: ReturnType<typeof setTimeout> | null
  identity: PrintIdentity | null
  authorization: number | null
  createdAt: number
  expiresAt: number
  deadline: number
  executing: boolean
}

export function createWatcher(deps: WatcherDeps): Watcher {
  const { printerId, monitor, alerts, log } = deps
  const now = deps.now ?? Date.now
  const clock = deps.monotonicNow ?? (() => performance.now())
  const scorer = createScorer()
  let timer: ReturnType<typeof setInterval> | null = null
  let busy = false
  let firstSeen: number | null = null
  /** Último alerta desta impressão (resolvido no fim dela). */
  let lastAlertId: string | null = null
  /** Alerta aguardando resposta. */
  let open: PendingAlert | null = null
  let generation = 0
  let stopped = true
  /** A impressão foi pausada (observado): ao voltar a imprimir, o aquecimento de 90 s recomeça. */
  let pausedSeen = false
  let resumedAt: number | null = null
  /** Alerta marcado `paused` (app/ntfy) e a impressora ainda não pausou. */
  let pendingPause: { id: string; at: number; ticket: PendingAlert } | null = null
  let offlineSince: number | null = null
  let swept = false
  let trackedStart: number | null = null
  let trackedExecution: number | null = null
  let trackedFile: string | null | undefined
  let warnedUnknown = false

  const publish = (state: 'off' | 'warming' | 'watching' | 'alert' | 'error', score: number | null = null): void =>
    monitor.setAi(printerId, { state, score })

  /** Pausa observada: o score antigo não vale e, ao retomar, o aquecimento recomeça. */
  function observePause(): void {
    scorer.reset()
    pausedSeen = true
  }

  const canPause = (): boolean => deps.driver.capabilities.includes('pause')

  function printIdentity(): PrintIdentity | null {
    const s = monitor.statusOf(printerId)
    const identity = monitor.executionIdentity(printerId)
    if (s?.state !== 'printing' || !identity || identity.fileName !== s.fileName) return null
    return identity
  }

  function samePrint(a: PrintIdentity | null, b: PrintIdentity | null): boolean {
    return a !== null && b !== null && a.generation === b.generation && a.startedAt === b.startedAt && a.fileName === b.fileName
  }

  function authorized(ticket: PendingAlert): boolean {
    const cfg = deps.settings.printer(printerId)
    return !stopped && open === ticket && ticket.authorization !== null &&
      deps.settings.known() && cfg.enabled && validAutoPauseMin(cfg.autoPauseMin) && cfg.autoPauseMin > 0 &&
      clock() >= ticket.createdAt && clock() <= ticket.expiresAt && ticket.deadline <= ticket.expiresAt &&
      canPause() && deps.settings.pauseAuthorization(printerId) === ticket.authorization &&
      samePrint(ticket.identity, printIdentity())
  }

  function revoke(ticket: PendingAlert, reason: string): void {
    if (ticket.timer) clearTimeout(ticket.timer)
    ticket.timer = null
    if (ticket.authorization !== null) log.info(`IA ${printerId}: pausa automática revogada (${reason}).`)
    ticket.authorization = null
  }

  function armAutoPause(ticket: PendingAlert): void {
    if (!authorized(ticket) || ticket.executing || ticket.timer) return
    ticket.timer = setTimeout(() => void onAutoPause(ticket), Math.max(0, ticket.deadline - clock()))
  }

  function clearOpen(): void {
    if (open?.timer) clearTimeout(open.timer)
    open = null
  }

  async function onAutoPause(ticket: PendingAlert): Promise<void> {
    if (ticket.timer) clearTimeout(ticket.timer)
    ticket.timer = null
    if (!authorized(ticket) || ticket.executing) {
      revoke(ticket, 'configuração, impressão ou capacidade incompatível')
      if (open === ticket && (clock() > ticket.expiresAt || monitor.statusOf(printerId)?.state !== 'printing')) {
        clearOpen()
        await alerts.mark(ticket.id, 'resolved', 'agent', ['open'])
      }
      return
    }
    if (clock() < ticket.deadline) { armAutoPause(ticket); return }
    ticket.executing = true
    try {
      // Cache/disco não bastam: a consulta atual precisa confirmar a permissão.
      if (!(await deps.settings.refresh()) || !authorized(ticket)) {
        revoke(ticket, 'permissão não confirmada na nuvem')
        return
      }
      const fresh = await deps.driver.status()
      if (!ticket.identity || !monitor.confirmExecution(printerId, ticket.identity.generation, fresh) || !authorized(ticket)) {
        revoke(ticket, 'impressão mudou durante a verificação')
        return
      }
      const cloudStatus = await alerts.status(ticket.id)
      if (!authorized(ticket)) {
        revoke(ticket, 'autorização mudou durante a verificação')
        return
      }
      if (cloudStatus !== 'open') {
        if (cloudStatus === 'ignored') scorer.ignore()
        revoke(ticket, 'alerta encerrado ou não verificável')
        if (cloudStatus !== null && open === ticket) clearOpen()
        return
      }
      if (scorer.smoothed < scorer.threshold * AUTO_PAUSE_KEEP) {
        clearOpen()
        await alerts.mark(ticket.id, 'resolved', 'agent', ['open'])
        return
      }
      if (clock() < ticket.deadline) { ticket.executing = false; armAutoPause(ticket); return }
      // Sem await entre autorização final e envio. Comando transmitido não é recolhido.
      log.info(`IA ${printerId}: pausa automática autorizada para o alerta ${ticket.id}.`)
      await deps.driver.pause()
      if (open === ticket) {
        clearOpen()
        observePause()
      }
      log.info(`IA ${printerId}: pausa automática enviada para o alerta ${ticket.id}.`)
      await alerts.mark(ticket.id, 'auto_paused', 'agent', ['open'])
      alerts.notifyAutoPaused(deps.settings.printer(printerId).name)
    } catch (e) {
      revoke(ticket, 'falha na verificação ou no envio')
      log.warn(`Pausa automática de ${printerId}: ${msg(e)}`)
    }
  }

  async function openAlert(jpeg: Buffer, score: number, identity: PrintIdentity | null): Promise<void> {
    const cfg = deps.settings.printer(printerId)
    const fileName = monitor.statusOf(printerId)?.fileName ?? null
    const createdAt = clock()
    const ticket: PendingAlert = {
      id: '', timer: null, identity, authorization: deps.settings.pauseAuthorization(printerId),
      createdAt, expiresAt: createdAt + ALERT_TTL_MS, deadline: createdAt + cfg.autoPauseMin * 60_000, executing: false,
    }
    open = ticket
    let id: string
    try {
      ;({ id } = await alerts.open({ printerId, printerName: cfg.name, fileName, score, jpeg, autoPauseMin: authorized(ticket) ? cfg.autoPauseMin : 0, canPause: canPause() }))
    } catch (e) {
      if (open === ticket) clearOpen()
      throw e
    }
    if (stopped || open !== ticket) {
      await alerts.mark(id, 'resolved', 'agent', ['open'])
      return
    }
    lastAlertId = id
    ticket.id = id
    if (!authorized(ticket)) revoke(ticket, 'autorização mudou durante a abertura do alerta')
    armAutoPause(ticket)
  }

  async function pollOpen(): Promise<void> {
    if (!open || open.id === '') return
    const ticket = open
    const id = ticket.id
    const s = await alerts.status(id)
    if (open !== ticket || s === null || s === 'open') return
    if (s === 'ignored') scorer.ignore()
    if (s === 'paused') {
      // a pausa é um job; confere em PAUSE_VERIFY_MS se a impressora pausou de fato
      pendingPause = { id, at: now(), ticket: open }
      scorer.reset()
    }
    if (s === 'auto_paused') observePause()
    clearOpen()
  }

  /** A pausa pedida (ntfy/app) não aconteceu: reabre o alerta, que passa a depender do app. */
  async function reopenAfterFailedPause(p: { id: string; at: number; ticket: PendingAlert }): Promise<void> {
    pendingPause = null
    const run = generation
    if (stopped || !samePrint(p.ticket.identity, printIdentity())) return
    const cfg = deps.settings.printer(printerId)
    log.warn(`${cfg.name}: a pausa pedida pelo alerta não aconteceu em ${PAUSE_VERIFY_MS / 1000} s. Reabri o alerta.`)
    await alerts.mark(p.id, 'open', 'agent', ['paused'])
    if (stopped || run !== generation || open || !samePrint(p.ticket.identity, printIdentity())) return
    open = { ...p.ticket, timer: null, executing: false, deadline: clock() + cfg.autoPauseMin * 60_000 }
    if (!authorized(open)) revoke(open, 'autorização antiga não vale para o alerta reaberto')
    armAutoPause(open)
  }

  /** Alertas `open` que ficaram para trás (queda do agente, impressão anterior). Roda uma vez, com a nuvem acessível. */
  async function sweepStale(state: string): Promise<void> {
    const run = generation
    const rows = await alerts.listOpen(printerId)
    if (rows === null || stopped || run !== generation) return // tenta de novo no próximo ciclo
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
    trackedExecution = null
    trackedFile = undefined
    resumedAt = null
    pausedSeen = false
    pendingPause = null
    offlineSince = null
    scorer.reset()
    if (id) await alerts.mark(id, 'resolved', 'agent', ['open', 'ignored'])
  }

  async function tick(): Promise<void> {
    const run = generation
    if (open && clock() > open.expiresAt) {
      const expired = open
      revoke(expired, 'alerta expirado')
      clearOpen()
      await alerts.mark(expired.id, 'resolved', 'agent', ['open'])
      if (stopped || run !== generation) return
    }
    if (open && !authorized(open)) revoke(open, 'configuração ou impressão atualizada')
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
    if (stopped || run !== generation) return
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
    const monStart = monitor.executionIdentity(printerId)?.startedAt ?? null
    const execution = monitor.executionIdentity(printerId)?.generation ?? null
    const fileName = monitor.statusOf(printerId)?.fileName ?? null
    // outra impressão sem passar por um estado ocioso: o alerta e o aquecimento da anterior não valem
    if ((monStart !== null && trackedStart !== null && monStart !== trackedStart) ||
      (trackedFile !== undefined && fileName !== trackedFile) ||
      (trackedExecution !== null && execution !== trackedExecution)) await endPrint()
    if (monStart !== null) trackedStart = monStart
    trackedFile = fileName
    trackedExecution = execution
    const startedAt = monStart ?? (firstSeen ??= now())
    firstSeen ??= startedAt
    scorer.setSensitivity(cfg.sensitivity)
    await pollOpen()
    if (stopped || run !== generation) return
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
      if (stopped || run !== generation) return
      pausedSeen = false // a pausa não aconteceu: nada a aquecer
    }
    if (pausedSeen) {
      // voltou a imprimir depois de uma pausa: aquecimento de novo a partir daqui
      pausedSeen = false
      resumedAt = now()
      scorer.reset()
    }

    const identity = printIdentity()
    const detector = await deps.detector()
    if (stopped || run !== generation) return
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
    if (stopped || run !== generation || monitor.statusOf(printerId)?.state !== 'printing') return
    if (identity !== null && !samePrint(identity, printIdentity())) return
    if (!deps.settings.known() || !deps.settings.printer(printerId).enabled) return
    const t = now() - base
    const r = scorer.push(score, t)
    if (r.trigger && !open) await openAlert(jpeg, r.smoothed, identity)
    publish(open ? 'alert' : scorer.warming(t) ? 'warming' : 'watching', r.smoothed)
  }

  return {
    start() {
      if (timer) return
      stopped = false
      generation++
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
      generation++
      if (timer) clearInterval(timer)
      timer = null
      clearOpen()
      pendingPause = null
      lastAlertId = null
      firstSeen = null
      trackedStart = null
      trackedExecution = null
      trackedFile = undefined
      resumedAt = null
      pausedSeen = false
      offlineSince = null
      swept = false
      scorer.reset()
    },
  }
}
