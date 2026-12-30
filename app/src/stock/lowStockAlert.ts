import { db as defaultDb, type PrintHubDB } from '../db/db'
import { repos } from '../db/repo'
import { SETTINGS_ID } from '../db/seeds'
import type { Filament } from '../domain/types'
import { filamentLabel } from '../quote/form'
import { DEFAULT_NTFY_SERVER, ntfyServerError } from '../settings/ntfyTopic'
import { formatG } from './format'
import { buildSpoolViews, isLowStock } from './stock'

/**
 * Aviso de estoque baixo pelo ntfy, direto do app (sem agente).
 * Uma vez por rolo até ele sair do estado baixo. A marca fica só neste aparelho (tabela `meta`, não sincroniza),
 * para não regravar o rolo e disputar a sincronização com outra edição dele. Sem internet o envio falha e a marca
 * não é gravada: o próximo consumo ou pesagem daquele rolo tenta de novo.
 */
export const LOW_STOCK_META_KEY = 'lowStockAlerted'
const TIMEOUT_MS = 10_000

export type NtfySender = (url: string, message: string) => Promise<void>

/** Texto sem dados pessoais: só o filamento e o restante. */
export function lowStockMessage(filament: Filament | undefined, remainingG: number): string {
  return `PrintHub: ${filament ? filamentLabel(filament) : 'Um filamento'} está acabando: ${formatG(remainingG)}.`
}

export const sendNtfy: NtfySender = async (url, message) => {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    // Corpo em texto puro e sem cabeçalhos extras: pedido "simples", sem preflight de CORS.
    const res = await fetch(url, { method: 'POST', body: message, signal: ctrl.signal })
    if (!res.ok) throw new Error(`ntfy respondeu ${res.status}`)
  } finally {
    clearTimeout(timer)
  }
}

async function readAlerted(db: PrintHubDB): Promise<Set<string>> {
  try {
    const raw = (await db.meta.get(LOW_STOCK_META_KEY))?.value
    const list: unknown = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

const inFlight = new Set<string>()

/** Confere os rolos e manda o aviso dos que ficaram abaixo do limite. Devolve os ids avisados agora. */
export async function checkLowStock(spoolIds: string[], db: PrintHubDB = defaultDb, send: NtfySender = sendNtfy): Promise<string[]> {
  const r = repos(db)
  const settings = await r.settings.get(SETTINGS_ID)
  const topic = settings?.ntfyTopic?.trim() ?? ''
  const server = (settings?.ntfyServer?.trim() || DEFAULT_NTFY_SERVER).replace(/\/+$/, '')
  if (!settings || !topic || ntfyServerError(server)) return []

  const alerted = await readAlerted(db)
  const before = new Set(alerted)
  const events = await r.spoolEvents.list()
  const sent: string[] = []
  for (const id of new Set(spoolIds)) {
    const spool = await r.spools.get(id)
    if (!spool) {
      alerted.delete(id)
      continue
    }
    const view = buildSpoolViews([spool], events.filter((e) => e.spoolId === id))[0]
    const low = spool.status === 'active' && isLowStock(view.remainingG, settings)
    if (!low) {
      alerted.delete(id)
      continue
    }
    if (alerted.has(id) || inFlight.has(id)) continue
    inFlight.add(id)
    try {
      const filament = await r.filaments.get(spool.filamentId)
      await send(`${server}/${encodeURIComponent(topic)}`, lowStockMessage(filament, view.remainingG))
      alerted.add(id)
      sent.push(id)
    } catch {
      // sem internet ou servidor fora: tenta de novo na próxima mudança deste rolo
    } finally {
      inFlight.delete(id)
    }
  }
  const changed = alerted.size !== before.size || [...alerted].some((x) => !before.has(x))
  if (changed) await db.meta.put({ key: LOW_STOCK_META_KEY, value: JSON.stringify([...alerted]) })
  return sent
}

let queue: Promise<unknown> = Promise.resolve()

/**
 * Dispara a conferência sem esperar nem falhar quem chamou (gravar no estoque nunca depende da rede).
 * As conferências rodam uma de cada vez, na ordem: dois consumos seguidos nunca mandam dois avisos.
 */
export function queueLowStockCheck(spoolIds: string[], db: PrintHubDB = defaultDb): void {
  if (!spoolIds.length) return
  queue = queue.then(() => checkLowStock(spoolIds, db)).catch(() => {})
}

/** Espera as conferências na fila terminarem (testes). */
export const lowStockIdle = (): Promise<unknown> => queue
