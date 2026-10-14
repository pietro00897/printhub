import { beforeEach, expect, test } from 'vitest'
import { PrintHubDB } from './db'
import { getDeviceLocation, setDeviceLocation } from './deviceLocation'

let db: PrintHubDB
beforeEach(() => {
  db = new PrintHubDB(`test-${crypto.randomUUID()}`)
})

test('começa sem local', async () => {
  expect(await getDeviceLocation(db)).toBeNull()
})

test('grava, troca e limpa o local', async () => {
  await setDeviceLocation('seed-location-casa-a', db)
  expect(await getDeviceLocation(db)).toBe('seed-location-casa-a')
  await setDeviceLocation('seed-location-casa-b', db)
  expect(await getDeviceLocation(db)).toBe('seed-location-casa-b')
  await setDeviceLocation(null, db)
  expect(await getDeviceLocation(db)).toBeNull()
})
