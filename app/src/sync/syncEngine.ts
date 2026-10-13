import type { Table } from 'dexie'
import { KINDS, type PrintHubDB, type Stored } from '../db/db'
import type { Syncable } from '../domain/types'
import type { RemoteStore } from './types'

const CURSOR_KEY = 'lastSyncedAt'
const isNewer = (a: string, b: string) => Date.parse(a) > Date.parse(b)

export async function syncOnce(db: PrintHubDB, remote: RemoteStore, pageSize = 1000): Promise<{ pushed: number; pulled: number }> {
  let pushed = 0
  let pulled = 0

  for (const kind of KINDS) {
    const table = db.table(kind) as Table<Stored<Syncable>, string>
    const dirty = await table.where('dirty').equals(1).toArray()
    if (!dirty.length) continue
    await remote.push(
      dirty.map(({ dirty: _dirty, ...data }) => ({ kind, id: data.id, data, updated_at: data.updatedAt, deleted: data.deleted })),
    )
    await db.transaction('rw', table, async () => {
      for (const rec of dirty) {
        const current = await table.get(rec.id)
        if (current && current.updatedAt === rec.updatedAt) await table.update(rec.id, { dirty: 0 })
      }
    })
    pushed += dirty.length
  }

  let cursor = (await db.meta.get(CURSOR_KEY))?.value ?? null
  for (;;) {
    const page = await remote.pullSince(cursor, pageSize)
    for (const r of page) {
      if (!(KINDS as readonly string[]).includes(r.kind)) continue
      const table = db.table(r.kind) as Table<Stored<Syncable>, string>
      await db.transaction('rw', table, async () => {
        const local = await table.get(r.id)
        if (local && !isNewer(r.updated_at, local.updatedAt)) return
        await table.put({
          ...(r.data as Syncable),
          id: r.id,
          updatedAt: new Date(r.updated_at).toISOString(),
          deleted: r.deleted,
          dirty: 0,
        })
        pulled++
      })
    }
    if (page.length) {
      cursor = page[page.length - 1].synced_at
      await db.meta.put({ key: CURSOR_KEY, value: cursor })
    }
    if (page.length < pageSize) break
  }

  return { pushed, pulled }
}
