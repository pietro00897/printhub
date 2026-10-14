import { expect, test } from 'vitest'
import { PrintHubDB } from './db'
import { getDeviceId } from './device'

test('gera um id e devolve o mesmo nas próximas chamadas', async () => {
  const db = new PrintHubDB(`dev-${crypto.randomUUID()}`)
  const a = await getDeviceId(db)
  expect(a).toBeTruthy()
  expect(await getDeviceId(db)).toBe(a)
})

test('aparelhos (bancos) diferentes têm ids diferentes', async () => {
  const a = await getDeviceId(new PrintHubDB(`dev-${crypto.randomUUID()}`))
  const b = await getDeviceId(new PrintHubDB(`dev-${crypto.randomUUID()}`))
  expect(a).not.toBe(b)
})
