import type { Cloud } from '../cloud'
import type { Logger } from '../log'
import type { PrinterDriver } from './driver'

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
}

export interface History {
  /** Guarda o último print iniciado pelo app nessa impressora (projeto/peça do payload). */
  noteStart(printerId: string, info: AppPrintInfo): void
  record(rec: HistoryRecord): Promise<void>
}

export interface HistoryDeps {
  cloud: Pick<Cloud, 'insertHistory'>
  drivers: ReadonlyMap<string, Pick<PrinterDriver, 'fileGrams'>>
  log: Pick<Logger, 'info' | 'warn' | 'error'>
  now?: () => Date
}

/** Margem em que um print do app ainda é associado ao print observado, mesmo com o nome do arquivo diferente. */
const RECENT_MS = 5 * 60_000

function norm(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name
  return base.replace(/\.(gcode|gx|3mf)$/i, '').trim().toLowerCase()
}

export function createHistory(deps: HistoryDeps): History {
  const now = deps.now ?? (() => new Date())
  const last = new Map<string, AppPrintInfo & { at: number }>()

  return {
    noteStart(printerId, info) {
      last.set(printerId, { ...info, at: now().getTime() })
    },

    async record(rec) {
      const fileName = rec.fileName ?? 'Impressão'
      const mine = last.get(rec.printerId)
      let match: (AppPrintInfo & { at: number }) | null = null
      if (mine) {
        const sameName = rec.fileName !== null && norm(rec.fileName) === norm(mine.fileName)
        const recent = rec.startedAt.getTime() - mine.at <= RECENT_MS && rec.startedAt.getTime() >= mine.at - RECENT_MS
        if (sameName || recent) match = mine
      }
      let grams: Array<{ tool: number; grams: number }> | null = null
      try {
        const driver = deps.drivers.get(rec.printerId)
        grams = driver && rec.fileName ? await driver.fileGrams(rec.fileName) : null
        if (grams && grams.length === 0) grams = null
      } catch (e) {
        deps.log.warn(`Não consegui ler as gramas de ${fileName}: ${e instanceof Error ? e.message : String(e)}`)
      }
      try {
        await deps.cloud.insertHistory({
          printer_id: rec.printerId,
          file_name: fileName,
          started_at: rec.startedAt.toISOString(),
          finished_at: now().toISOString(),
          result: rec.result,
          grams,
          project_id: match?.projectId ?? null,
          part_id: match?.partId ?? null,
        })
        if (match) last.delete(rec.printerId)
      } catch (e) {
        deps.log.error(`Não consegui gravar o histórico de ${fileName}: ${e instanceof Error ? e.message : String(e)}`)
      }
    },
  }
}
