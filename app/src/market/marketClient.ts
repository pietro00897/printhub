import { hasCapability, ONLINE_WINDOW_MS } from '../agents/agentsClient'
import { newId, nowIso } from '../domain/ids'
import type { Agent, MarketPayload, MarketSearch, MarketSourceResult } from '../domain/types'

export class OfflineError extends Error {
  constructor() {
    super('offline')
  }
}

export type InvokeFn = (name: string, options: { body: unknown }) => Promise<{ data: unknown; error: unknown }>

export async function searchMarket(keywords: string, invoke: InvokeFn, online: boolean): Promise<MarketSourceResult[]> {
  if (!online) throw new OfflineError()
  const { data, error } = await invoke('market-search', { body: { keywords } })
  if (error) throw error instanceof Error ? error : new Error(String(error))
  return (data as { sources: MarketSourceResult[] }).sources
}

export type MarketPosition = 'below' | 'within' | 'above'

export function positionVsMarket(priceCents: number, medianCents: number, tolerancePct = 10): MarketPosition {
  const diffPct = ((priceCents - medianCents) / medianCents) * 100
  if (diffPct < -tolerancePct) return 'below'
  if (diffPct > tolerancePct) return 'above'
  return 'within'
}

/** Mediana das medianas das fontes com resultado ok. */
export function referenceMedian(results: MarketSourceResult[]): number | null {
  const medians = results
    .filter((r) => r.status === 'ok' && r.summary)
    .map((r) => r.summary!.medianCents)
    .sort((x, y) => x - y)
  if (medians.length === 0) return null
  const mid = Math.floor(medians.length / 2)
  return medians.length % 2 ? medians[mid] : Math.round((medians[mid - 1] + medians[mid]) / 2)
}

/** Busca de peça impressa: "3d" na frente do termo, sem repetir se já começa com 3d (ML3). */
export function with3d(keywords: string): string {
  const k = keywords.trim()
  if (!k) return k
  return /^3d(\s|$)/i.test(k) ? k : `3d ${k}`
}

export const amazonSearchUrl = (keywords: string) => `https://www.amazon.com.br/s?k=${encodeURIComponent(keywords)}`

/** Agente (não pausado) visto agora com a capacidade de mercado da fonte? */
export function hasOnlineAgent(agents: Agent[], source: MarketPayload['source'], now: number = Date.now()): boolean {
  return hasCapability(agents, `market:${source}`, now, ONLINE_WINDOW_MS)
}

/** Substitui o resultado da mesma fonte ou acrescenta. */
export function mergeResult(results: MarketSourceResult[], incoming: MarketSourceResult): MarketSourceResult[] {
  return results.some((r) => r.source === incoming.source)
    ? results.map((r) => (r.source === incoming.source ? incoming : r))
    : [...results, incoming]
}

export function newMarketSearch(keywords: string, results: MarketSourceResult[], quoteId: string | null): MarketSearch {
  const now = nowIso()
  return { id: newId(), quoteId, keywords, results, createdAt: now, updatedAt: now, deleted: false }
}
