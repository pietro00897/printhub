import { assertEquals, assertRejects } from 'jsr:@std/assert@1'
import { getMlToken, mlSearchUrl, resetMlTokenCache, searchMercadoLivre } from './mercadolivre.ts'
import type { FetchFn } from './types.ts'

const reply = (body: unknown, status = 200): FetchFn => () => Promise.resolve(new Response(JSON.stringify(body), { status }))

Deno.test('resultado ok vira resumo + anúncios', async () => {
  const r = await searchMercadoLivre('suporte headset', reply({
    results: [
      { title: 'Suporte A', price: 39.9, permalink: 'https://ml/a', thumbnail: 'https://img/a' },
      { title: 'Suporte B', price: 59.9, permalink: 'https://ml/b' },
    ],
  }), 'tok')
  assertEquals(r.status, 'ok')
  assertEquals(r.summary, { minCents: 3990, medianCents: 4990, maxCents: 5990, count: 2 })
  assertEquals(r.listings[0], { title: 'Suporte A', priceCents: 3990, url: 'https://ml/a', image: 'https://img/a' })
  assertEquals(r.fallbackUrl, 'https://lista.mercadolivre.com.br/suporte-headset')
})

Deno.test('thumbnail http:// vira https://', async () => {
  const r = await searchMercadoLivre('x', reply({ results: [{ title: 'A', price: 1, permalink: 'https://ml/a', thumbnail: 'http://img/a' }] }), 'tok')
  assertEquals(r.listings[0].image, 'https://img/a')
})

Deno.test('403 vira bloqueado', async () => {
  assertEquals((await searchMercadoLivre('x', reply({}, 403), 'tok')).status, 'blocked')
})

Deno.test('sem resultados vira vazio', async () => {
  assertEquals((await searchMercadoLivre('x', reply({ results: [] }), 'tok')).status, 'empty')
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
