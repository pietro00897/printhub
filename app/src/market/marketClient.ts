import { newId, nowIso } from '../domain/ids'
import type { MarketSearch, MarketSourceResult } from '../domain/types'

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

export function referenceMedian(results: MarketSourceResult[]): number | null {
  const ml = results.find((r) => r.source === 'mercadolivre' && r.summary)
  const any = ml ?? results.find((r) => r.summary)
  return any?.summary?.medianCents ?? null
}

export function newMarketSearch(keywords: string, results: MarketSourceResult[], quoteId: string | null): MarketSearch {
  const now = nowIso()
  return { id: newId(), quoteId, keywords, results, createdAt: now, updatedAt: now, deleted: false }
}
