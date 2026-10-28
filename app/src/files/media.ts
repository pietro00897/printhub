import type { FileKind } from '../domain/types'

export function fileKind(name: string, mime: string): FileKind {
  const n = name.toLowerCase()
  if (n.endsWith('.stl')) return 'stl'
  if (n.endsWith('.3mf')) return '3mf'
  if (n.endsWith('.obj')) return 'obj'
  if (n.endsWith('.gcode') || n.endsWith('.gco') || n.endsWith('.gx')) return 'gcode'
  if (mime.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/.test(n)) return 'photo'
  return 'other'
}

// Mantém a proporção e nunca aumenta.
export function fitWithin(w: number, h: number, max: number): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(w, h))
  if (scale >= 1) return { width: w, height: h }
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) }
}

function drawScaled(source: CanvasImageSource, w: number, h: number, max: number): HTMLCanvasElement {
  const { width, height } = fitWithin(w, h, max)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas-unavailable')
  ctx.drawImage(source, 0, 0, width, height)
  return canvas
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode-failed'))), 'image/jpeg', quality)
  })
}

export async function compressImage(blob: Blob, max = 1600, quality = 0.85): Promise<Blob> {
  const bitmap = await createImageBitmap(blob)
  try {
    return await canvasToBlob(drawScaled(bitmap, bitmap.width, bitmap.height, max), quality)
  } finally {
    bitmap.close?.()
  }
}

export async function makeThumb(source: Blob | HTMLCanvasElement, max = 256): Promise<string> {
  if (source instanceof HTMLCanvasElement) {
    return drawScaled(source, source.width, source.height, max).toDataURL('image/jpeg', 0.7)
  }
  const bitmap = await createImageBitmap(source)
  try {
    return drawScaled(bitmap, bitmap.width, bitmap.height, max).toDataURL('image/jpeg', 0.7)
  } finally {
    bitmap.close?.()
  }
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body = ''] = dataUrl.split(',')
  const mime = /^data:([^;]+)/.exec(head)?.[1] ?? 'application/octet-stream'
  const bin = atob(body)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

export function downscaleDataUrl(dataUrl: string, max = 256): Promise<string> {
  return makeThumb(dataUrlToBlob(dataUrl), max)
}

/** JPEG do conteúdo atual de um canvas (WebGL com preserveDrawingBuffer), até `max` px no lado maior. */
export function captureCanvas(canvas: HTMLCanvasElement, max = 800, quality = 0.8): string {
  return drawScaled(canvas, canvas.width, canvas.height, max).toDataURL('image/jpeg', quality)
}
