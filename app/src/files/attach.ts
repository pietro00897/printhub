import { db as defaultDb, type PrintHubDB } from '../db/db'
import { newId, nowIso } from '../domain/ids'
import type { FileRef, Project } from '../domain/types'
import { putLocalFile, removeLocalFile } from './fileStore'
import { compressImage, fileKind, makeThumb } from './media'

function readBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(blob)
  })
}

export async function attachFile(
  project: Project,
  file: File,
  opts: { partId?: string | null; deviceId: string },
  db: PrintHubDB = defaultDb,
): Promise<Project> {
  const kind = fileKind(file.name, file.type)
  const partId = opts.partId ?? null
  let blob: Blob = file
  let thumb: string | null = null
  let mime = file.type || 'application/octet-stream'
  if (kind === 'photo') {
    blob = await compressImage(file)
    thumb = await makeThumb(blob)
    mime = blob.type || 'image/jpeg'
  }
  const id = newId()
  const data = await readBytes(blob)
  await putLocalFile(project.id, data, mime, id, db)
  const ref: FileRef = {
    id,
    name: file.name,
    kind,
    mime,
    sizeBytes: data.byteLength,
    thumbDataUrl: thumb,
    deviceId: opts.deviceId,
    partId,
    createdAt: nowIso(),
  }
  return {
    ...project,
    files: [...project.files, ref],
    parts: partId
      ? project.parts.map((p) => (p.id === partId ? { ...p, fileIds: [...p.fileIds, id] } : p))
      : project.parts,
  }
}

export async function removeAttachment(project: Project, fileId: string, db: PrintHubDB = defaultDb): Promise<Project> {
  await removeLocalFile(fileId, db)
  return {
    ...project,
    files: project.files.filter((f) => f.id !== fileId),
    parts: project.parts.map((p) => (p.fileIds.includes(fileId) ? { ...p, fileIds: p.fileIds.filter((i) => i !== fileId) } : p)),
  }
}

export function setThumbnail(project: Project, fileId: string, thumbDataUrl: string): Project {
  return { ...project, files: project.files.map((f) => (f.id === fileId ? { ...f, thumbDataUrl } : f)) }
}

export const isLocal = (f: FileRef, deviceId: string) => f.deviceId === deviceId
