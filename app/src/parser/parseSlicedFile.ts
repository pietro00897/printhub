import { parseGcodeText } from './gcode'
import { parse3mf } from './threemf'
import type { ParsedSlice } from './types'

const HEAD_BYTES = 512 * 1024
const TAIL_BYTES = 512 * 1024

export function readBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(blob)
  })
}

async function readHeadAndTail(file: Blob, encoding: string): Promise<string> {
  const decoder = new TextDecoder(encoding)
  if (file.size <= HEAD_BYTES + TAIL_BYTES) return decoder.decode(await readBytes(file))
  const head = decoder.decode(await readBytes(file.slice(0, HEAD_BYTES)))
  const tail = decoder.decode(await readBytes(file.slice(file.size - TAIL_BYTES)))
  return `${head}\n${tail}`
}

export async function parseSlicedFile(file: File): Promise<ParsedSlice> {
  const name = file.name.toLowerCase()
  try {
    if (name.endsWith('.3mf')) return parse3mf(new Uint8Array(await readBytes(file)))
    if (name.endsWith('.gcode') || name.endsWith('.gco')) return parseGcodeText(await readHeadAndTail(file, 'utf-8'))
    // .gx (FlashPrint): cabeçalho binário com miniatura seguido de G-code em texto
    if (name.endsWith('.gx')) return parseGcodeText(await readHeadAndTail(file, 'latin1'))
  } catch {
    return { materials: [], warnings: ['corrupt-file'] }
  }
  return { materials: [], warnings: ['unsupported-format'] }
}
