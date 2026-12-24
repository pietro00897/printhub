import { createClient } from 'jsr:@supabase/supabase-js@2'
import { getMlToken, mlSearchUrl, searchMercadoLivre } from '../_shared/market/mercadolivre.ts'
import { searchShopee } from '../_shared/market/shopee.ts'
import type { MarketSourceResult } from '../_shared/market/types.ts'

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })

// Só contas logadas: a chave anon vai dentro do app e passaria pelo verify_jwt sozinha.
const auth = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
  auth: { persistSession: false },
})

async function loggedIn(req: Request): Promise<boolean> {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? ''
  if (!token) return false
  const { data, error } = await auth.auth.getUser(token)
  return !error && !!data.user
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method-not-allowed' }, 405)
  if (!(await loggedIn(req))) return json({ error: 'unauthorized' }, 401)
  const body = (await req.json().catch(() => ({}))) as { keywords?: unknown }
  if (typeof body.keywords !== 'string') return json({ error: 'keywords-required' }, 400)
  const q = body.keywords.trim().slice(0, 120)
  if (!q) return json({ error: 'keywords-required' }, 400)

  const ml = (async (): Promise<MarketSourceResult> => {
    try {
      const token = await getMlToken(fetch, Deno.env.get('ML_CLIENT_ID') ?? '', Deno.env.get('ML_CLIENT_SECRET') ?? '')
      return await searchMercadoLivre(q, fetch, token)
    } catch {
      return { source: 'mercadolivre', status: 'error', summary: null, listings: [], fallbackUrl: mlSearchUrl(q), message: 'Mercado Livre indisponível agora' }
    }
  })()

  const sources = await Promise.all([ml, searchShopee(q, fetch)])
  return json({ sources })
})
