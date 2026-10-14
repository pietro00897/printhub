import type { JobRow } from '../cloud'
import { amazonSearchUrl, parseAmazonSearch, type ParsedSearch } from '../market/amazon'
import type { MarketBrowser } from '../market/browser'
import type { MarketCache } from '../market/cache'
import { shopeeSearchUrl, parseShopeeSearch } from '../market/shopee'
import { summarize } from '../market/stats'
import type { MarketSourceResult } from '../types'

export interface MarketDeps {
  browser: Pick<MarketBrowser, 'fetchHtml'>
  cache: MarketCache
  limiter: { wait(): Promise<void> }
  signal?: AbortSignal
}

const MAX_LISTINGS = 20

const SOURCES = {
  amazon: { url: amazonSearchUrl, parse: parseAmazonSearch, waitFor: '[data-component-type="s-search-result"]' },
  shopee: { url: shopeeSearchUrl, parse: parseShopeeSearch, waitFor: '.shopee-search-item-result__item' },
} satisfies Record<string, { url: (k: string) => string; parse: (html: string) => ParsedSearch; waitFor: string }>

function readPayload(job: JobRow): { source: keyof typeof SOURCES; keywords: string } {
  const { source, keywords } = job.payload
  if (source !== 'amazon' && source !== 'shopee') throw new Error('Trabalho inválido: fonte desconhecida.')
  if (typeof keywords !== 'string' || keywords.trim() === '') throw new Error('Trabalho inválido: falta "keywords".')
  return { source, keywords: keywords.trim() }
}

/** Bloqueio e erro de página viram `status`, nunca falha do job. Só payload inválido lança. */
export async function handleMarket(job: JobRow, deps: MarketDeps): Promise<MarketSourceResult> {
  const { source, keywords } = readPayload(job)
  const def = SOURCES[source]
  const url = def.url(keywords)
  const base = { source, fallbackUrl: url }

  const cached = await deps.cache.get(source, keywords).catch(() => null)
  if (cached) return cached

  try {
    await deps.limiter.wait()
    if (deps.signal?.aborted) throw new Error('Trabalho cancelado.')
    const html = await deps.browser.fetchHtml(url, { waitFor: def.waitFor, signal: deps.signal })
    const parsed = def.parse(html)
    if (parsed.blocked) {
      return { ...base, status: 'blocked', summary: null, listings: [], message: 'O site bloqueou a consulta automática.' }
    }
    const listings = parsed.listings.slice(0, MAX_LISTINGS)
    const summary = summarize(listings.map((l) => l.priceCents))
    const result: MarketSourceResult = summary
      ? { ...base, status: 'ok', summary, listings }
      : { ...base, status: 'empty', summary: null, listings: [] }
    await deps.cache.set(source, keywords, result).catch(() => {})
    return result
  } catch (e) {
    if (deps.signal?.aborted) throw e
    const message = e instanceof Error ? e.message : String(e)
    return { ...base, status: 'error', summary: null, listings: [], message }
  }
}
