import { db as defaultDb, type PrintHubDB } from '../db/db'
import { repo, repos, type Repo } from '../db/repo'
import { SETTINGS_ID } from '../db/seeds'
import type { Project, Quote } from '../domain/types'

/** Prazos que a Config oferece para a limpeza automática (0 = nunca). */
export const CLEANUP_DAY_OPTIONS = [0, 60, 90, 180, 365] as const

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Orçamentos que a limpeza automática pode apagar: parados há mais de `days` dias, não aprovados
 * e sem projeto nem cliente cadastrado ligados a eles (esses nunca somem sozinhos).
 */
export function staleQuotes(quotes: Quote[], projects: Project[], days: number, now = Date.now()): Quote[] {
  if (!(days > 0)) return []
  const linked = new Set(projects.filter((p) => !p.deleted && p.quoteId).map((p) => p.quoteId))
  const limit = now - days * DAY_MS
  return quotes.filter((q) => {
    if (q.deleted || q.status === 'approved' || q.clientId || linked.has(q.id)) return false
    const touched = Date.parse(q.updatedAt || q.createdAt)
    return Number.isFinite(touched) && touched < limit
  })
}

const LAST_RUN_KEY = 'printhub:quote-cleanup:last'

/** Roda a limpeza no máximo uma vez por dia neste aparelho. Devolve quantos orçamentos apagou. */
export async function runQuoteCleanup(db: PrintHubDB = defaultDb, now = Date.now(), storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage): Promise<number> {
  const last = Number(storage?.getItem(LAST_RUN_KEY) ?? 0)
  if (last && now - last < DAY_MS) return 0
  const r = repos(db)
  const settings = await r.settings.get(SETTINGS_ID)
  storage?.setItem(LAST_RUN_KEY, String(now))
  const days = settings?.quoteCleanupDays ?? 0
  if (!(days > 0)) return 0
  const stale = staleQuotes(await r.quotes.list(), await r.projects.list(), days, now)
  for (const q of stale) await r.quotes.remove(q.id)
  return stale.length
}

/** Apaga um orçamento e devolve a função que desfaz (grava de volta o mesmo orçamento). */
export async function deleteQuote(quote: Quote, quotes: Repo<Quote> = repo.quotes): Promise<() => Promise<void>> {
  await quotes.remove(quote.id)
  return async () => {
    await quotes.save({ ...quote, deleted: false })
  }
}
