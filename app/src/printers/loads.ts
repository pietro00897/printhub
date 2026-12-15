import { useLiveQuery } from 'dexie-react-hooks'
import { db as defaultDb, type PrintHubDB } from '../db/db'
import { repo, repos } from '../db/repo'
import type { PrinterLoad } from '../domain/types'

export const loadId = (printerId: string, tool: number): string => `load:${printerId}:${tool}`

export interface MarkResult {
  /** slot de onde o rolo saiu (outro slot ou outra impressora); null se não estava carregado em outro lugar */
  movedFrom: { printerId: string; tool: number } | null
}

/** Marca o rolo no slot. Um rolo ocupa um slot só: sai de onde estava. Não cria SpoolEvent nem mexe em gramas. */
export async function marcar(printerId: string, tool: number, spoolId: string, db: PrintHubDB = defaultDb): Promise<MarkResult> {
  const r = repos(db).printerLoads
  const mine = loadId(printerId, tool)
  let movedFrom: MarkResult['movedFrom'] = null
  for (const l of await r.list()) {
    if (l.spoolId === spoolId && l.id !== mine) {
      movedFrom = { printerId: l.printerId, tool: l.tool }
      await r.remove(l.id)
    }
  }
  const current = await r.get(mine)
  if (!current || current.spoolId !== spoolId) {
    await r.save({ id: mine, printerId, tool, spoolId, updatedAt: '', deleted: false })
  }
  return { movedFrom }
}

export async function remover(printerId: string, tool: number, db: PrintHubDB = defaultDb): Promise<void> {
  await repos(db).printerLoads.remove(loadId(printerId, tool))
}

/** Rolos carregados (todas as impressoras); undefined enquanto carrega. */
export function useLoads(): PrinterLoad[] | undefined {
  return useLiveQuery(() => repo.printerLoads.list(), [])
}
