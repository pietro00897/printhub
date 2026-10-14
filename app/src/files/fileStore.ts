import { db as defaultDb, type LocalFile, type PrintHubDB } from '../db/db'
import { newId, nowIso } from '../domain/ids'

export async function putLocalFile(
  projectId: string,
  data: ArrayBuffer,
  mime: string,
  id = newId(),
  db: PrintHubDB = defaultDb,
): Promise<string> {
  await db.localFiles.put({ id, projectId, mime, data, createdAt: nowIso() })
  return id
}

export function getLocalFile(id: string, db: PrintHubDB = defaultDb): Promise<LocalFile | undefined> {
  return db.localFiles.get(id)
}

export async function removeLocalFile(id: string, db: PrintHubDB = defaultDb): Promise<void> {
  await db.localFiles.delete(id)
}

export async function removeProjectFiles(projectId: string, db: PrintHubDB = defaultDb): Promise<void> {
  await db.localFiles.where('projectId').equals(projectId).delete()
}

// Apaga blobs que nenhum projeto ativo referencia neste aparelho (ex.: projeto removido em outro aparelho).
export async function gcLocalFiles(deviceId: string, db: PrintHubDB = defaultDb): Promise<number> {
  const referenced = new Set<string>()
  await db.projects.each((p) => {
    if (p.deleted) return
    for (const f of p.files) if (f.deviceId === deviceId) referenced.add(f.id)
  })
  const orphans = (await db.localFiles.toCollection().primaryKeys()).filter((id) => !referenced.has(id))
  await db.localFiles.bulkDelete(orphans)
  return orphans.length
}

export async function storageEstimate(): Promise<{ usedBytes: number; quotaBytes: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null
  const { usage, quota } = await navigator.storage.estimate()
  return { usedBytes: usage ?? 0, quotaBytes: quota ?? 0 }
}

// Pede armazenamento persistente só uma vez; o resultado do navegador é devolvido apenas na primeira chamada.
export async function requestPersistentStorage(db: PrintHubDB = defaultDb): Promise<boolean> {
  if (await db.meta.get('persistRequested')) return false
  await db.meta.put({ key: 'persistRequested', value: '1' })
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false
  return navigator.storage.persist()
}
