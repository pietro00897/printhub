import { newId } from '../domain/ids'
import { db as defaultDb, type PrintHubDB } from './db'

const KEY = 'deviceId'

export async function getDeviceId(db: PrintHubDB = defaultDb): Promise<string> {
  return db.transaction('rw', db.meta, async () => {
    const existing = await db.meta.get(KEY)
    if (existing) return existing.value
    const value = newId()
    await db.meta.put({ key: KEY, value })
    return value
  })
}
