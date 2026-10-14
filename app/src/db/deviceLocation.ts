import { db as defaultDb, type PrintHubDB } from './db'

const KEY = 'deviceLocationId'

// Local deste aparelho: fica em `meta` e nunca sincroniza.
export async function getDeviceLocation(db: PrintHubDB = defaultDb): Promise<string | null> {
  return (await db.meta.get(KEY))?.value ?? null
}

export async function setDeviceLocation(id: string | null, db: PrintHubDB = defaultDb): Promise<void> {
  if (id === null) await db.meta.delete(KEY)
  else await db.meta.put({ key: KEY, value: id })
}
