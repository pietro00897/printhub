import { TIMEOUT_MS } from './http.ts'
import { summarize } from './stats.ts'
import type { FetchFn, MarketSourceResult } from './types.ts'

export function shopeeSearchUrl(q: string): string {
  return `https://shopee.com.br/search?keyword=${encodeURIComponent(q.trim())}`
}

interface ShopeeItem {
  item_basic?: { name: string; price: number; itemid: number; shopid: number; image?: string }
}

// Melhor esforço: a Shopee costuma bloquear chamadas automatizadas. Bloqueio nunca é erro fatal.
export async function searchShopee(q: string, fetchFn: FetchFn, timeoutMs = TIMEOUT_MS): Promise<MarketSourceResult> {
  const base = { source: 'shopee' as const, fallbackUrl: shopeeSearchUrl(q) }
  try {
    const url = `https://shopee.com.br/api/v4/search/search_items?by=relevancy&keyword=${encodeURIComponent(q)}&limit=30&newest=0&order=desc&page_type=search&scenario=PAGE_GLOBAL_SEARCH&version=2`
    const res = await fetchFn(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        accept: 'application/json',
        'x-api-source': 'pc',
        referer: shopeeSearchUrl(q),
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
      },
    })
    if (!res.ok) return { ...base, status: 'blocked', summary: null, listings: [], message: `HTTP ${res.status}` }
    const json = (await res.json()) as { items?: ShopeeItem[] | null }
    if (!Array.isArray(json.items)) return { ...base, status: 'blocked', summary: null, listings: [] }
    const listings = json.items
      .map((i) => i.item_basic)
      .filter((b): b is NonNullable<ShopeeItem['item_basic']> => !!b && typeof b.price === 'number')
      .map((b) => ({
        title: b.name,
        priceCents: Math.round(b.price / 1000),
        url: `https://shopee.com.br/product/${b.shopid}/${b.itemid}`,
        ...(b.image ? { image: `https://down-br.img.susercontent.com/file/${b.image}` } : {}),
      }))
    if (!listings.length) return { ...base, status: 'empty', summary: null, listings: [] }
    return { ...base, status: 'ok', summary: summarize(listings.map((l) => l.priceCents)), listings: listings.slice(0, 20) }
  } catch (e) {
    return { ...base, status: 'error', summary: null, listings: [], message: String(e) }
  }
}
