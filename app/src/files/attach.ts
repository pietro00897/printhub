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

// Parte lenta (compressão, miniatura, gravação do blob): não depende do estado do projeto.
export async function storeAttachment(
  projectId: string,
  file: File,
  opts: { partId?: string | null; deviceId: string },
  db: PrintHubDB = defaultDb,
): Promise<FileRef> {
  const kind = fileKind(file.name, file.type)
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
  await putLocalFile(projectId, data, mime, id, db)
  return {
    id,
    name: file.name,
    kind,
    mime,
    sizeBytes: data.byteLength,
    thumbDataUrl: thumb,
    deviceId: opts.deviceId,
    partId: opts.partId ?? null,
    createdAt: nowIso(),
  }
}

// Patch puro: acrescenta só esta referência ao projeto mais recente.
export function withAttachment(project: Project, ref: FileRef): Project {
  return {
    ...project,
    files: [...project.files, ref],
    parts: ref.partId
      ? project.parts.map((p) => (p.id === ref.partId ? { ...p, fileIds: [...p.fileIds, ref.id] } : p))
      : project.parts,
  }
}

export function withoutAttachment(project: Project, fileId: string): Project {
  return {
    ...project,
    files: project.files.filter((f) => f.id !== fileId),
    parts: project.parts.map((p) => (p.fileIds.includes(fileId) ? { ...p, fileIds: p.fileIds.filter((i) => i !== fileId) } : p)),
  }
}

export async function attachFile(
  project: Project,
  file: File,
  opts: { partId?: string | null; deviceId: string },
  db: PrintHubDB = defaultDb,
): Promise<Project> {
  return withAttachment(project, await storeAttachment(project.id, file, opts, db))
}

export async function removeAttachment(project: Project, fileId: string, db: PrintHubDB = defaultDb): Promise<Project> {
  await removeLocalFile(fileId, db)
  return withoutAttachment(project, fileId)
}

// Só preenche se ainda estiver vazia, para não sobrescrever a miniatura de uma foto.
export function setThumbnail(project: Project, fileId: string, thumbDataUrl: string): Project {
  return { ...project, files: project.files.map((f) => (f.id === fileId && !f.thumbDataUrl ? { ...f, thumbDataUrl } : f)) }
}

export const isLocal = (f: FileRef, deviceId: string) => f.deviceId === deviceId
