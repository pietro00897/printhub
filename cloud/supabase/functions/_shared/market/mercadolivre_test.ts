import { assertEquals, assertRejects } from 'jsr:@std/assert@1'
import { getMlToken, mlSearchUrl, resetMlTokenCache, searchMercadoLivre } from './mercadolivre.ts'
import type { FetchFn } from './types.ts'

const reply = (body: unknown, status = 200): FetchFn => () => Promise.resolve(new Response(JSON.stringify(body), { status }))

const route = (routes: Record<string, { body: unknown; status?: number }>): FetchFn => (url) => {
  const u = String(url)
  const key = Object.keys(routes).find((k) => u.includes(k))
  if (!key) return Promise.resolve(new Response('{}', { status: 404 }))
  return Promise.resolve(new Response(JSON.stringify(routes[key].body), { status: routes[key].status ?? 200 }))
}

Deno.test('produtos + anúncios viram resumo e listings', async () => {
  const r = await searchMercadoLivre('suporte headset', route({
    '/products/search': { body: { results: [
      { id: 'MLB1', name: 'Suporte A', pictures: [{ url: 'http://img/a' }] },
      { id: 'MLB2', name: 'Suporte B', pictures: [] },
    ] } },
    '/products/MLB1/items': { body: { results: [{ item_id: 'MLB10', price: 39.9, permalink: 'https://ml/a' }, { item_id: 'MLB11', price: 49.9 }] } },
    '/products/MLB2/items': { body: { results: [{ item_id: 'MLB20', price: 59.9 }] } },
  }), 'tok')
  assertEquals(r.status, 'ok')
  assertEquals(r.summary, { minCents: 3990, medianCents: 4990, maxCents: 5990, count: 3 })
  assertEquals(r.listings[0], { title: 'Suporte A', priceCents: 3990, url: 'https://ml/a', image: 'https://img/a' })
  assertEquals(r.listings[1].url, 'https://www.mercadolivre.com.br/p/MLB1')
  assertEquals(r.listings[2], { title: 'Suporte B', priceCents: 5990, url: 'https://www.mercadolivre.com.br/p/MLB2' })
  assertEquals(r.fallbackUrl, 'https://lista.mercadolivre.com.br/suporte-headset')
})

Deno.test('produto sem itens ou com falha é ignorado', async () => {
  const r = await searchMercadoLivre('x', route({
    '/products/search': { body: { results: [{ id: 'MLB1', name: 'A' }, { id: 'MLB2', name: 'B' }, { id: 'MLB3', name: 'C' }] } },
    '/products/MLB1/items': { body: { results: [] } },
    '/products/MLB2/items': { body: {}, status: 500 },
    '/products/MLB3/items': { body: { results: [{ price: 10 }, { price: 'x' }] } },
  }), 'tok')
  assertEquals(r.status, 'ok')
  assertEquals(r.listings.length, 1)
  assertEquals(r.listings[0].priceCents, 1000)
})

Deno.test('403 vira bloqueado', async () => {
  assertEquals((await searchMercadoLivre('x', reply({}, 403), 'tok')).status, 'blocked')
})

Deno.test('500 vira erro', async () => {
  assertEquals((await searchMercadoLivre('x', reply({}, 500), 'tok')).status, 'error')
})

Deno.test('sem produtos vira vazio', async () => {
  assertEquals((await searchMercadoLivre('x', reply({ results: [] }), 'tok')).status, 'empty')
})

Deno.test('produtos sem nenhum anúncio viram vazio', async () => {
  const r = await searchMercadoLivre('x', route({
    '/products/search': { body: { results: [{ id: 'MLB1', name: 'A' }] } },
    '/products/MLB1/items': { body: { results: [] } },
  }), 'tok')
  assertEquals(r.status, 'empty')
})

Deno.test('falha de rede vira erro', async () => {
  const r = await searchMercadoLivre('x', () => Promise.reject(new Error('offline')), 'tok')
  assertEquals(r.status, 'error')
})

Deno.test('token é reutilizado enquanto válido', async () => {
  resetMlTokenCache()
  let calls = 0
  const f: FetchFn = () => {
    calls++
    return Promise.resolve(new Response(JSON.stringify({ access_token: 'abc', expires_in: 21600 })))
  }
  assertEquals(await getMlToken(f, 'id', 'secret', 0), 'abc')
  assertEquals(await getMlToken(f, 'id', 'secret', 1000), 'abc')
  assertEquals(calls, 1)
})

Deno.test('mlSearchUrl', () => assertEquals(mlSearchUrl(' vaso  geométrico '), 'https://lista.mercadolivre.com.br/vaso-geom%C3%A9trico'))

const hang: FetchFn = (_url, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
  })

Deno.test('busca que trava vira erro por timeout', async () => {
  const r = await searchMercadoLivre('x', hang, 'tok', 20)
  assertEquals(r.status, 'error')
})

Deno.test('token que trava rejeita por timeout', async () => {
  resetMlTokenCache()
  await assertRejects(() => getMlToken(hang, 'id', 'secret', 0, 20))
})

Deno.test('401 limpa o cache do token', async () => {
  resetMlTokenCache()
  let tokenCalls = 0
  const f: FetchFn = () => {
    tokenCalls++
    return Promise.resolve(new Response(JSON.stringify({ access_token: 'abc', expires_in: 21600 })))
  }
  await getMlToken(f, 'id', 'secret', 0)
  assertEquals((await searchMercadoLivre('x', reply({}, 401), 'abc')).status, 'blocked')
  await getMlToken(f, 'id', 'secret', 1000)
  assertEquals(tokenCalls, 2)
})
