import { createExecutionTracker, type ExecutionIdentity } from './execution'
import type { Cloud, PrinterStatusRow } from '../cloud'
import type { Logger } from '../log'
import type { PrinterDriver } from './driver'
import type { History, HistoryResult } from './history'
import type { PrinterStatus } from './types'

export interface MonitoredPrinter {
  printerId: string
  driver: Pick<PrinterDriver, 'status'>
}

export interface MonitorDeps {
  cloud: Pick<Cloud, 'upsertPrinterStatus'>
  history: Pick<History, 'record'>
  printers: MonitoredPrinter[]
  log: Pick<Logger, 'info' | 'warn' | 'error'>
  /** Há alguém olhando essa impressora ao vivo? (poll de 2 s em vez de 5 s) */
  isViewed?: (printerId: string) => boolean
  now?: () => number
  pollMs?: number
  viewedPollMs?: number
  heartbeatUpsertMs?: number
  /** Chamado uma vez por impressora, depois do primeiro status real (não offline). */
  onFirstStatus?: (printerId: string) => void
}

export interface Monitor {
  start(): void
  stop(): void
  /** Guarda o caminho da última foto no bucket para entrar no próximo upsert. */
  setSnapshotPath(printerId: string, path: string): void
  /** Publica `offline` para todas as impressoras (usado ao encerrar o agente). */
  markOffline(): Promise<void>
  /** Último estado conhecido (null antes do primeiro poll). */
  stateOf(printerId: string): PrinterStatus['state'] | null
  /** Último status conhecido (null antes do primeiro poll). */
  statusOf(printerId: string): PrinterStatus | null
  /** Quando a impressão atual começou (ms), ou null se não está imprimindo/pausada. */
  printStartedAt(printerId: string): number | null
  executionIdentity(printerId: string): ExecutionIdentity | null
  confirmExecution(printerId: string, generation: number, status: PrinterStatus): boolean
  /** Estado da IA que entra no próximo upsert (`ai_state`/`ai_score`). */
  setAi(printerId: string, ai: AiPublish): void
}

export interface AiPublish {
  state: 'off' | 'warming' | 'watching' | 'alert' | 'error'
  score: number | null
}

const AI_OFF: AiPublish = { state: 'off', score: null }
const OFFLINE_AFTER = 3
const OFFLINE_MESSAGE = 'Impressora sem resposta.'

const OFFLINE_STATUS: PrinterStatus = {
  state: 'offline', progress: 0, fileName: null, elapsedS: null, remainingS: null,
  nozzle: null, nozzleTarget: null, bed: null, bedTarget: null, light: null, message: OFFLINE_MESSAGE,
}

function near(a: number | null, b: number | null, tol: number): boolean {
  if (a === null || b === null) return a === b
  return Math.abs(a - b) < tol
}

/** Mudou algo que valha um upsert: estado, progresso ±1%, temperaturas ±1 °C, arquivo, luz ou mensagem. */
export function isRelevantChange(prev: PrinterStatus, next: PrinterStatus): boolean {
  return (
    prev.state !== next.state ||
    prev.fileName !== next.fileName ||
    prev.light !== next.light ||
    prev.message !== next.message ||
    !near(prev.progress, next.progress, 0.01) ||
    !near(prev.nozzle, next.nozzle, 1) ||
    !near(prev.nozzleTarget, next.nozzleTarget, 1) ||
    !near(prev.bed, next.bed, 1) ||
    !near(prev.bedTarget, next.bedTarget, 1)
  )
}

function endResult(next: PrinterStatus['state']): HistoryResult | null {
  if (next === 'finished') return 'completed'
  if (next === 'error') return 'error'
  if (next === 'idle') return 'cancelled'
  return null
}

function toRow(printerId: string, s: PrinterStatus, snapshotPath: string | undefined, ai: AiPublish = AI_OFF): PrinterStatusRow {
  return {
    printer_id: printerId,
    state: s.state,
    progress: Math.min(1, Math.max(0, s.progress)),
    file_name: s.fileName,
    elapsed_s: s.elapsedS === null ? null : Math.round(s.elapsedS),
    remaining_s: s.remainingS === null ? null : Math.round(s.remainingS),
    nozzle: s.nozzle,
    nozzle_target: s.nozzleTarget,
    bed: s.bed,
    bed_target: s.bedTarget,
    light: s.light,
    message: s.message,
    ...(snapshotPath ? { snapshot_path: snapshotPath } : {}),
    ai_state: ai.state,
    ai_score: ai.score === null ? null : Math.round(ai.score * 1000) / 1000,
  }
}

interface PrinterRuntime {
  execution: ReturnType<typeof createExecutionTracker>
  failures: number
  /** Último status publicado/conhecido (offline incluído). */
  current: PrinterStatus | null
  /** Último status enviado à nuvem. */
  sent: PrinterStatus | null
  sentAt: number
  /** Último estado real (não offline), para detectar as transições mesmo depois de uma queda. */
  lastReal: PrinterStatus | null
  startedAt: number | null
  /** Polls offline confirmados desde que a impressora estava imprimindo. */
  offlinePolls: number
  seenReal: boolean
  snapshotPath?: string
  ai: AiPublish
  sentAi: AiPublish | null
  timer: ReturnType<typeof setTimeout> | null
}

export function createMonitor(deps: MonitorDeps): Monitor {
  const { cloud, log } = deps
  const now = deps.now ?? Date.now
  const pollMs = deps.pollMs ?? 5_000
  const viewedMs = deps.viewedPollMs ?? 2_000
  const keepaliveMs = deps.heartbeatUpsertMs ?? 60_000
  const runtime = new Map<string, PrinterRuntime>()
  let running = false
  let run = 0

  function rt(id: string): PrinterRuntime {
    let r = runtime.get(id)
    if (!r) {
      r = { execution: createExecutionTracker(now), failures: 0, current: null, sent: null, sentAt: 0, lastReal: null, startedAt: null, offlinePolls: 0, seenReal: false, ai: AI_OFF, sentAi: null, timer: null }
      runtime.set(id, r)
    }
    return r
  }

  const active = (s: PrinterStatus | null): boolean => s?.state === 'printing' || s?.state === 'paused'

  async function pollOnce(p: MonitoredPrinter): Promise<void> {
    const r = rt(p.printerId)
    const epoch = run
    let next: PrinterStatus | null = null
    try {
      next = await p.driver.status()
      if (!running || epoch !== run) return
      r.failures = 0
    } catch (e) {
      if (!running || epoch !== run) return
      r.failures++
      if (r.failures < OFFLINE_AFTER) return
      if (r.failures === OFFLINE_AFTER) {
        log.warn(`Impressora ${p.printerId} sem resposta: ${e instanceof Error ? e.message : String(e)}`)
      }
      next = OFFLINE_STATUS
    }
    if (!running || epoch !== run) return
    r.execution.observe(next)
    if (next.state === 'offline') {
      // o driver pode devolver offline direto: trata igual a uma falha confirmada
      r.failures = Math.max(r.failures, OFFLINE_AFTER)
    }

    if (next.state === 'offline' && active(r.lastReal)) r.offlinePolls++

    if (next.state !== 'offline') {
      const prev = r.lastReal
      const wasOffline = r.offlinePolls > 0
      r.offlinePolls = 0
      if (active(prev) && !active(next)) {
        let result = endResult(next.state)
        // imprimindo → offline → ociosa: não dá para saber se foi cancelada, então conta como interrompida
        const interrupted = result === 'cancelled' && wasOffline
        if (interrupted) result = 'error'
        if (result) {
          const startedAt = new Date(r.startedAt ?? now())
          await deps.history.record({
            printerId: p.printerId,
            fileName: prev?.fileName ?? next.fileName,
            startedAt,
            result,
            progress: prev?.progress,
            ...(interrupted ? { message: 'Interrompida (impressora ficou offline)' } : {}),
          })
        }
        if (!running || epoch !== run) return
        r.startedAt = null
      }
      if (active(next) && !active(prev)) {
        r.startedAt = now() - (next.elapsedS ?? 0) * 1000
      }
      r.lastReal = next
      if (!r.seenReal) {
        r.seenReal = true
        try {
          deps.onFirstStatus?.(p.printerId)
        } catch (e) {
          log.warn(`Primeiro status de ${p.printerId}: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
    }

    r.current = next
    if (!running) return // encerrando: o `offline` final não pode ser sobrescrito por um poll atrasado
    const aiChanged = r.sentAi === null || r.sentAi.state !== r.ai.state || !near(r.sentAi.score, r.ai.score, 0.01)
    const due = r.sent === null || aiChanged || isRelevantChange(r.sent, next) || now() - r.sentAt >= keepaliveMs
    if (!due) return
    try {
      const ai = r.ai
      await cloud.upsertPrinterStatus(toRow(p.printerId, next, r.snapshotPath, next.state === 'offline' ? AI_OFF : ai))
      if (!running || epoch !== run) return
      r.sentAi = ai
      r.sent = next
      r.sentAt = now()
    } catch (e) {
      log.warn(`Não consegui publicar o status de ${p.printerId}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  function loop(p: MonitoredPrinter): void {
    if (!running) return
    const r = rt(p.printerId)
    const epoch = run
    void pollOnce(p)
      .catch((e: unknown) => log.error(`Monitor de ${p.printerId}: ${e instanceof Error ? e.message : String(e)}`))
      .finally(() => {
        if (!running || epoch !== run) return
        r.timer = setTimeout(() => loop(p), deps.isViewed?.(p.printerId) ? viewedMs : pollMs)
      })
  }

  return {
    start() {
      if (running) return
      running = true
      run++
      for (const p of deps.printers) loop(p)
    },
    stop() {
      running = false
      run++
      for (const r of runtime.values()) r.execution.invalidate()
      for (const r of runtime.values()) {
        if (r.timer) clearTimeout(r.timer)
        r.timer = null
      }
    },
    async markOffline() {
      await Promise.allSettled(
        deps.printers.map(async (p) => {
          try {
            await cloud.upsertPrinterStatus(toRow(p.printerId, OFFLINE_STATUS, undefined))
          } catch (e) {
            log.warn(`Não consegui marcar ${p.printerId} como offline: ${e instanceof Error ? e.message : String(e)}`)
          }
        }),
      )
    },
    setSnapshotPath(printerId, path) {
      rt(printerId).snapshotPath = path
    },
    stateOf(printerId) {
      return runtime.get(printerId)?.current?.state ?? null
    },
    statusOf(printerId) {
      return runtime.get(printerId)?.current ?? null
    },
    executionIdentity(printerId) {
      return running ? runtime.get(printerId)?.execution.current() ?? null : null
    },
    confirmExecution(printerId, generation, status) {
      if (!running) return false
      const identity = rt(printerId).execution.observe(status)
      return status.state === 'printing' && identity?.generation === generation
    },
    printStartedAt(printerId) {
      return runtime.get(printerId)?.startedAt ?? null
    },
    setAi(printerId, ai) {
      rt(printerId).ai = ai
    },
  }
}
