import { getMlToken, mlSearchUrl, searchMercadoLivre } from '../_shared/market/mercadolivre.ts'
import { searchShopee } from '../_shared/market/shopee.ts'
import type { MarketSourceResult } from '../_shared/market/types.ts'

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const body = (await req.json().catch(() => ({}))) as { keywords?: unknown }
  if (typeof body.keywords !== 'string') return json({ error: 'keywords-required' }, 400)
  const q = body.keywords.trim().slice(0, 120)
  if (!q) return json({ error: 'keywords-required' }, 400)

  const ml = (async (): Promise<MarketSourceResult> => {
    try {
      const token = await getMlToken(fetch, Deno.env.get('ML_CLIENT_ID') ?? '', Deno.env.get('ML_CLIENT_SECRET') ?? '')
      return await searchMercadoLivre(q, fetch, token)
    } catch (e) {
      return { source: 'mercadolivre', status: 'error', summary: null, listings: [], fallbackUrl: mlSearchUrl(q), message: String(e) }
    }
  })()

  const sources = await Promise.all([ml, searchShopee(q, fetch)])
  return json({ sources })
})
