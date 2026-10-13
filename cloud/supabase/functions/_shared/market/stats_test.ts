import { assertEquals } from 'jsr:@std/assert@1'
import { summarize } from './stats.ts'

Deno.test('remove outlier pelo IQR', () => {
  assertEquals(summarize([1000, 2000, 3000, 4000, 100000]), { minCents: 1000, medianCents: 2500, maxCents: 4000, count: 4 })
})
Deno.test('um preço só', () => {
  assertEquals(summarize([500]), { minCents: 500, medianCents: 500, maxCents: 500, count: 1 })
})
Deno.test('vazio ou inválido', () => {
  assertEquals(summarize([]), null)
  assertEquals(summarize([0, -1]), null)
})
