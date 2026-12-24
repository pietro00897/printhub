import { beforeEach, expect, test } from 'vitest'
import { claimLocalData, DB_OWNER_KEY, wipeLocalData } from './accountGuard'
import { PrintHubDB } from './db'
import { repos } from './repo'
import { ensureSeeds } from './seeds'

let db: PrintHubDB
beforeEach(async () => {
  db = new PrintHubDB(`test-${crypto.randomUUID()}`)
  await ensureSeeds(db)
})

async function addClient(name: string) {
  await db.clients.put({ id: name, name, updatedAt: '', deleted: false, dirty: 1 } as never)
}

test('instalação antiga fica com a conta que entrar', async () => {
  await addClient('Ana')
  expect(await claimLocalData(db, 'u1')).toBe('claimed')
  expect(await db.clients.count()).toBe(1)
  expect((await db.meta.get(DB_OWNER_KEY))?.value).toBe('u1')
})

test('a mesma conta mantém os dados', async () => {
  await claimLocalData(db, 'u1')
  await addClient('Ana')
  expect(await claimLocalData(db, 'u1')).toBe('same')
  expect(await db.clients.count()).toBe(1)
})

test('outra conta no mesmo aparelho não vê nem sobe os dados da anterior', async () => {
  await claimLocalData(db, 'u1')
  await addClient('Ana')
  expect(await claimLocalData(db, 'u2')).toBe('wiped')
  expect(await db.clients.count()).toBe(0)
  expect(await db.clients.where('dirty').equals(1).count()).toBe(0)
  expect((await db.meta.get(DB_OWNER_KEY))?.value).toBe('u2')
  // volta com os dados de exemplo
  expect((await repos(db).printers.list()).length).toBeGreaterThan(0)
})

test('wipeLocalData limpa tudo e recoloca os exemplos', async () => {
  await addClient('Ana')
  await db.meta.put({ key: DB_OWNER_KEY, value: 'u1' })
  await wipeLocalData(db)
  expect(await db.clients.count()).toBe(0)
  expect(await db.meta.get(DB_OWNER_KEY)).toBeUndefined()
  expect((await repos(db).printers.list()).length).toBeGreaterThan(0)
})
