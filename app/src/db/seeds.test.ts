import { beforeEach, expect, test } from 'vitest'
import { PrintHubDB } from './db'
import { repos } from './repo'
import { SEED_CHANNELS, SEED_LOCATIONS, SEED_PRINTERS, ensureSeeds } from './seeds'

let db: PrintHubDB
beforeEach(() => {
  db = new PrintHubDB(`test-${crypto.randomUUID()}`)
})

test('cria dados iniciais limpos (não sobem na sync)', async () => {
  await ensureSeeds(db)
  expect(await db.printers.count()).toBe(SEED_PRINTERS.length)
  expect(await db.channels.count()).toBe(SEED_CHANNELS.length)
  expect(await db.locations.count()).toBe(SEED_LOCATIONS.length)
  expect((await db.settings.get('singleton'))?.lowStockG).toBe(150)
  expect((await db.settings.get('singleton'))?.dirty).toBe(0)
  expect(await db.printers.where('dirty').equals(1).count()).toBe(0)
  expect(await db.locations.where('dirty').equals(1).count()).toBe(0)
})

test('é idempotente e não ressuscita itens removidos', async () => {
  await ensureSeeds(db)
  await repos(db).printers.remove(SEED_PRINTERS[0].id)
  await ensureSeeds(db)
  expect(await db.printers.count()).toBe(SEED_PRINTERS.length)
  expect((await repos(db).printers.list()).length).toBe(SEED_PRINTERS.length - 1)
})

test('configurações iniciais trazem o servidor ntfy padrão e tópico vazio', async () => {
  await ensureSeeds(db)
  const s = await db.settings.get('singleton')
  expect(s?.ntfyServer).toBe('https://ntfy.sh')
  expect(s?.ntfyTopic).toBe('')
})
