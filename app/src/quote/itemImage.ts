import type { ItemImage } from '../domain/types'
import { compressImage } from '../files/media'
import { ChunkLoadError, loadChunk } from '../platform/loadChunk'
import type { LoadedModel, ModelKind } from '../viewer/loadModel'

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024

export class ImageError extends Error {}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error ?? new Error('read-failed'))
    reader.readAsDataURL(blob)
  })
}

export async function imageFromUpload(file: File): Promise<ItemImage> {
  if (file.size > MAX_IMAGE_BYTES) throw new ImageError('Imagem grande demais.')
  try {
    const blob = await compressImage(file, 800, 0.8)
    return { dataUrl: await blobToDataUrl(blob), source: 'upload' }
  } catch {
    throw new ImageError('Não consegui abrir esta imagem.')
  }
}

export function modelKindOf(name: string): ModelKind | null {
  const n = name.toLowerCase()
  if (n.endsWith('.stl')) return 'stl'
  if (n.endsWith('.3mf')) return '3mf'
  if (n.endsWith('.obj')) return 'obj'
  return null
}

export async function imageFromModel(file: File, colorHex: string): Promise<ItemImage> {
  let model: LoadedModel | undefined
  let dispose: ((o: LoadedModel['object']) => void) | undefined
  try {
    const kind = modelKindOf(file.name)
    if (!kind) throw new Error('unsupported')
    // three só baixa aqui, na primeira imagem gerada de um modelo
    const [load, disp, render] = await loadChunk(() =>
      Promise.all([import('../viewer/loadModel'), import('../viewer/dispose'), import('../viewer/renderModel')]),
    )
    dispose = disp.disposeObject
    model = load.loadModel(kind, await file.arrayBuffer())
    return { dataUrl: await render.renderModelImage(model, colorHex), source: 'model' }
  } catch (e) {
    if (e instanceof ChunkLoadError) throw e
    throw new ImageError('Não consegui gerar a imagem deste arquivo. Envie uma foto.')
  } finally {
    if (model) dispose?.(model.object)
  }
}
