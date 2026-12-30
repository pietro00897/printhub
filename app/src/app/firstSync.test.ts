import { expect, test } from 'vitest'
import { PrintHubDB } from '../db/db'
import { FIRST_SYNC_KEY, markFirstSync } from './firstSync'

test('marca a primeira sincronização uma vez só', async () => {
  const db = new PrintHubDB(`test-${crypto.randomUUID()}`)
  await markFirstSync(db, '2026-12-28T10:00:00.000Z')
  await markFirstSync(db, '2026-12-29T10:00:00.000Z')
  expect((await db.meta.get(FIRST_SYNC_KEY))?.value).toBe('2026-12-28T10:00:00.000Z')
})
