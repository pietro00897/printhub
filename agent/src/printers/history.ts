import type { Cloud, PrintHistoryRow } from '../cloud'
import type { Logger } from '../log'
import type { PrinterDriver } from './driver'
import type { FinishedJob } from './types'

export type HistoryResult = 'completed' | 'cancelled' | 'error'

export interface AppPrintInfo {
  fileName: string
  projectId?: string | null
  partId?: string | null
}

export interface HistoryRecord {
  printerId: string
  fileName: string | null
  startedAt: Date
  result: HistoryResult
  /** Último progresso visto imprimindo (0 a 1). */
  progress?: number
  /** Motivo extra (só vai para o log; a tabela não tem coluna de mensagem). */
  message?: string
}

export interface History {
  /** Guarda o último print iniciado pelo app nessa impressora (projeto/peça do payload). */
  noteStart(printerId: string, info: AppPrintInfo): void
  record(rec: HistoryRecord): Promise<void>
  /** Tenta gravar de novo o que ficou na fila (falhas anteriores). */
  flush(): Promise<void>
  /** Quantos registros aguardam na fila em memória. */
  pending(): number
}

export interface HistoryDeps {
  cloud: Pick<Cloud, 'insertHistory'>
  drivers: ReadonlyMap<string, Pick<PrinterDriver, 'fileGrams' | 'finishedJob'>>
  log: Pick<Logger, 'info' | 'warn' | 'error'>
  now?: () => Date
  /** Espera entre as tentativas (substituível nos testes). */
  sleep?: (ms: number) => Promise<void>
}

/** Margem em que um print do app ainda é associado ao print observado, mesmo com o nome do arquivo diferente. */
const RECENT_MS = 5 * 60_000
/** Um `noteStart` sem print correspondente some depois disso. */
const NOTE_TTL_MS = 24 * 60 * 60_000
const RETRY_DELAYS_MS = [1_000, 3_000]
const QUEUE_MAX = 20
const QUEUE_RETRY_MS = 60_000

function norm(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name
  return base.replace(/\.(gcode|gx|3mf)$/i, '').trim().toLowerCase()
}

const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e))

export function createHistory(deps: HistoryDeps): History {
  const now = deps.now ?? (() => new Date())
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const last = new Map<string, AppPrintInfo & { at: number }>()
  const queue: PrintHistoryRow[] = []
  let queueTimer: ReturnType<typeof setTimeout> | null = null

  function prune(): void {
    const t = now().getTime()
    for (const [k, v] of last) if (t - v.at > NOTE_TTL_MS) last.delete(k)
  }

  /** Até 3 tentativas com espera crescente. */
  async function insertWithRetry(row: PrintHistoryRow): Promise<boolean> {
    for (let i = 0; i <= RETRY_DELAYS_MS.length; i++) {
      try {
        await deps.cloud.insertHistory(row)
        return true
      } catch (e) {
        deps.log.warn(`Não consegui gravar o histórico de ${row.file_name} (tentativa ${i + 1} de ${RETRY_DELAYS_MS.length + 1}): ${errMsg(e)}`)
        if (i < RETRY_DELAYS_MS.length) await sleep(RETRY_DELAYS_MS[i])
      }
    }
    return false
  }

  function scheduleQueue(): void {
    if (queueTimer || queue.length === 0) return
    queueTimer = setTimeout(() => {
      queueTimer = null
      void flush()
    }, QUEUE_RETRY_MS)
    queueTimer.unref?.()
  }

  async function flush(): Promise<void> {
    for (const row of queue.splice(0)) {
      try {
        await deps.cloud.insertHistory(row)
      } catch {
        queue.push(row)
      }
    }
    scheduleQueue()
  }

  return {
    noteStart(printerId, info) {
      prune()
      last.set(printerId, { ...info, at: now().getTime() })
    },

    pending: () => queue.length,
    flush,

    async record(rec) {
      prune()
      const fileName = rec.fileName ?? 'Impressão'
      if (rec.message) deps.log.warn(`${fileName}: ${rec.message}`)
      const mine = last.get(rec.printerId)
      let match: (AppPrintInfo & { at: number }) | null = null
      if (mine) {
        const sameName = rec.fileName !== null && norm(rec.fileName) === norm(mine.fileName)
        const recent = rec.startedAt.getTime() - mine.at <= RECENT_MS && rec.startedAt.getTime() >= mine.at - RECENT_MS
        if (sameName || recent) match = mine
      }
      const driver = deps.drivers.get(rec.printerId)
      let fileGrams: Array<{ tool: number; grams: number }> | null = null
      try {
        fileGrams = driver && rec.fileName ? await driver.fileGrams(rec.fileName) : null
        if (fileGrams && fileGrams.length === 0) fileGrams = null
      } catch (e) {
        deps.log.warn(`Não consegui ler as gramas de ${fileName}: ${errMsg(e)}`)
      }
      let job: FinishedJob | null = null
      if (driver?.finishedJob) {
        try {
          job = await driver.finishedJob(rec.fileName)
        } catch (e) {
          deps.log.warn(`Não consegui ler o histórico da impressora para ${fileName}: ${errMsg(e)}`)
        }
      }
      const result = job?.result ?? rec.result
      let grams = fileGrams
      let progress: number | null = null
      // só o driver com histórico próprio (Moonraker) tem fim confiável para gravar o progresso e as gramas gastas
      if (driver?.finishedJob && result !== 'completed') {
        progress = job?.progress ?? rec.progress ?? null
        grams =
          job?.usedGrams && job.usedGrams.length > 0
            ? job.usedGrams
            : progress !== null && fileGrams
              ? fileGrams.map((g) => ({ tool: g.tool, grams: Math.round(g.grams * progress! * 10) / 10 }))
              : null
      }
      const row: PrintHistoryRow = {
        printer_id: rec.printerId,
        file_name: fileName,
        started_at: rec.startedAt.toISOString(),
        finished_at: now().toISOString(),
        result,
        grams,
        project_id: match?.projectId ?? null,
        part_id: match?.partId ?? null,
        external_id: job?.externalId ?? null,
        progress,
      }
      if (queue.length > 0) await flush()
      if (await insertWithRetry(row)) {
        if (match) last.delete(rec.printerId)
        return
      }
      if (queue.length >= QUEUE_MAX) {
        const dropped = queue.shift()
        deps.log.error(`Fila do histórico cheia: descartei o registro de ${dropped?.file_name ?? 'impressão'}.`)
      }
      queue.push(row)
      if (match) last.delete(rec.printerId)
      deps.log.error(`Não consegui gravar o histórico de ${fileName}; vou tentar de novo mais tarde.`)
      scheduleQueue()
    },
  }
}
