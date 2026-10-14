import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { PrintHubDB } from '../db/db'
import { getLocalFile, putLocalFile, removeLocalFile, removeProjectFiles, requestPersistentStorage, storageEstimate } from './fileStore'

let db: PrintHubDB
beforeEach(() => {
  db = new PrintHubDB(`fs-${crypto.randomUUID()}`)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const bytes = (...n: number[]) => new Uint8Array(n).buffer

test('guarda e lê um arquivo local', async () => {
  const id = await putLocalFile('p1', bytes(1, 2, 3), 'model/stl', undefined, db)
  const f = await getLocalFile(id, db)
  expect(f?.projectId).toBe('p1')
  expect(f?.mime).toBe('model/stl')
  expect(Array.from(new Uint8Array(f!.data))).toEqual([1, 2, 3])
})

test('aceita id explícito e remove um arquivo', async () => {
  expect(await putLocalFile('p1', bytes(1), 'x', 'fixed', db)).toBe('fixed')
  await removeLocalFile('fixed', db)
  expect(await getLocalFile('fixed', db)).toBeUndefined()
})

test('removeProjectFiles apaga só os do projeto', async () => {
  await putLocalFile('p1', bytes(1), 'x', 'a', db)
  await putLocalFile('p1', bytes(2), 'x', 'b', db)
  await putLocalFile('p2', bytes(3), 'x', 'c', db)
  await removeProjectFiles('p1', db)
  expect(await db.localFiles.count()).toBe(1)
  expect(await getLocalFile('c', db)).toBeDefined()
})

test('storageEstimate devolve null sem a API e os valores com ela', async () => {
  vi.stubGlobal('navigator', {})
  expect(await storageEstimate()).toBeNull()
  vi.stubGlobal('navigator', { storage: { estimate: async () => ({ usage: 10, quota: 100 }) } })
  expect(await storageEstimate()).toEqual({ usedBytes: 10, quotaBytes: 100 })
})

test('requestPersistentStorage pede uma única vez', async () => {
  const persist = vi.fn(async () => true)
  vi.stubGlobal('navigator', { storage: { persist } })
  expect(await requestPersistentStorage(db)).toBe(true)
  expect(await requestPersistentStorage(db)).toBe(false)
  expect(persist).toHaveBeenCalledTimes(1)
})
