import { assertEquals } from 'jsr:@std/assert@1'
import { searchShopee, shopeeSearchUrl } from './shopee.ts'
import type { FetchFn } from './types.ts'

const reply = (body: unknown, status = 200): FetchFn => () => Promise.resolve(new Response(JSON.stringify(body), { status }))

Deno.test('itens ok', async () => {
  const r = await searchShopee('vaso', reply({
    items: [
      { item_basic: { name: 'Vaso 1', price: 2990000, itemid: 11, shopid: 22, image: 'abc' } },
      { item_basic: { name: 'Vaso 2', price: 4990000, itemid: 12, shopid: 22 } },
    ],
  }))
  assertEquals(r.status, 'ok')
  assertEquals(r.listings[0], { title: 'Vaso 1', priceCents: 2990, url: 'https://shopee.com.br/product/22/11', image: 'https://down-br.img.susercontent.com/file/abc' })
  assertEquals(r.summary?.count, 2)
})

Deno.test('resposta de bloqueio da Shopee', async () => {
  const r = await searchShopee('vaso', reply({ error: 90309999 }))
  assertEquals(r.status, 'blocked')
  assertEquals(r.fallbackUrl, shopeeSearchUrl('vaso'))
})

Deno.test('HTTP 403 também é bloqueio', async () => {
  assertEquals((await searchShopee('vaso', reply({}, 403))).status, 'blocked')
})

Deno.test('shopeeSearchUrl', () => assertEquals(shopeeSearchUrl('vaso 3d'), 'https://shopee.com.br/search?keyword=vaso%203d'))

Deno.test('busca que trava vira erro por timeout', async () => {
  const hang: FetchFn = (_url, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
    })
  const r = await searchShopee('vaso', hang, 20)
  assertEquals(r.status, 'error')
})
