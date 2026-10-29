import { TIMEOUT_MS } from './http.ts'
import { summarize } from './stats.ts'
import type { FetchFn, MarketSourceResult } from './types.ts'

let cached: { token: string; expiresAt: number } | null = null

export function resetMlTokenCache() {
  cached = null
}

export async function getMlToken(fetchFn: FetchFn, clientId: string, clientSecret: string, now = Date.now(), timeoutMs = TIMEOUT_MS): Promise<string> {
  if (cached && cached.expiresAt > now) return cached.token
  const res = await fetchFn('https://api.mercadolibre.com/oauth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) throw new Error(`ml-token-${res.status}`)
  const json = (await res.json()) as { access_token: string; expires_in: number }
  cached = { token: json.access_token, expiresAt: now + (json.expires_in - 60) * 1000 }
  return json.access_token
}

export function mlSearchUrl(q: string): string {
  return `https://lista.mercadolivre.com.br/${encodeURIComponent(q.trim().replace(/\s+/g, '-'))}`
}

type MlProduct = { id: string; name?: string; pictures?: { url?: string; secure_url?: string }[] }
type MlProductItem = { item_id?: string; price?: number; permalink?: string }

const MAX_PRODUCTS = 10

// /sites/MLB/search devolve 403 para apps comuns; usamos o catálogo de produtos.
export async function searchMercadoLivre(q: string, fetchFn: FetchFn, token: string, timeoutMs = TIMEOUT_MS): Promise<MarketSourceResult> {
  const base = { source: 'mercadolivre' as const, fallbackUrl: mlSearchUrl(q) }
  try {
    const signal = AbortSignal.timeout(timeoutMs)
    const init = { headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, signal }
    const res = await fetchFn(`https://api.mercadolibre.com/products/search?status=active&site_id=MLB&q=${encodeURIComponent(q)}&limit=${MAX_PRODUCTS}`, init)
    if (res.status === 401) resetMlTokenCache()
    if (res.status === 401 || res.status === 403) return { ...base, status: 'blocked', summary: null, listings: [], message: `HTTP ${res.status}` }
    if (!res.ok) return { ...base, status: 'error', summary: null, listings: [], message: `HTTP ${res.status}` }
    const json = (await res.json()) as { results?: MlProduct[] }
    const products = (json.results ?? []).filter((p) => p && p.id).slice(0, MAX_PRODUCTS)
    const perProduct = await Promise.all(
      products.map(async (p) => {
        try {
          const r = await fetchFn(`https://api.mercadolibre.com/products/${encodeURIComponent(p.id)}/items`, init)
          if (!r.ok) return []
          const body = (await r.json()) as { results?: MlProductItem[] } | MlProductItem[]
          const items = Array.isArray(body) ? body : (body.results ?? [])
          const pic = p.pictures?.[0]
          const image = (pic?.secure_url ?? pic?.url)?.replace(/^http:\/\//, 'https://')
          return items
            .filter((it) => typeof it.price === 'number')
            .map((it) => ({
              title: p.name ?? p.id,
              priceCents: Math.round(it.price! * 100),
              url: it.permalink || `https://www.mercadolivre.com.br/p/${p.id}`,
              ...(image ? { image } : {}),
            }))
        } catch {
          return []
        }
      }),
    )
    const listings = perProduct.flat()
    if (!listings.length) return { ...base, status: 'empty', summary: null, listings: [] }
    return { ...base, status: 'ok', summary: summarize(listings.map((l) => l.priceCents)), listings: listings.slice(0, 20) }
  } catch (e) {
    return { ...base, status: 'error', summary: null, listings: [], message: String(e) }
  }
}
