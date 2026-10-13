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

export async function searchMercadoLivre(q: string, fetchFn: FetchFn, token: string, timeoutMs = TIMEOUT_MS): Promise<MarketSourceResult> {
  const base = { source: 'mercadolivre' as const, fallbackUrl: mlSearchUrl(q) }
  try {
    const res = await fetchFn(`https://api.mercadolibre.com/sites/MLB/search?q=${encodeURIComponent(q)}&limit=50`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (res.status === 401) resetMlTokenCache()
    if (res.status === 401 || res.status === 403) return { ...base, status: 'blocked', summary: null, listings: [], message: `HTTP ${res.status}` }
    if (!res.ok) return { ...base, status: 'error', summary: null, listings: [], message: `HTTP ${res.status}` }
    const json = (await res.json()) as { results?: { title: string; price: number; permalink: string; thumbnail?: string }[] }
    const listings = (json.results ?? [])
      .filter((r) => typeof r.price === 'number')
      .map((r) => ({ title: r.title, priceCents: Math.round(r.price * 100), url: r.permalink, ...(r.thumbnail ? { image: r.thumbnail.replace(/^http:\/\//, 'https://') } : {}) }))
    if (!listings.length) return { ...base, status: 'empty', summary: null, listings: [] }
    return { ...base, status: 'ok', summary: summarize(listings.map((l) => l.priceCents)), listings: listings.slice(0, 20) }
  } catch (e) {
    return { ...base, status: 'error', summary: null, listings: [], message: String(e) }
  }
}
