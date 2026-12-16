import { parseGcodeText, ToolChangeCounter } from './gcode'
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

const SCAN_CHUNK = 8 * 1024 * 1024

/** G-code grande: lê o arquivo todo em pedaços só para contar as trocas de ferramenta (sem manter o texto). */
async function withToolChanges(file: Blob, encoding: string, parsed: ParsedSlice): Promise<ParsedSlice> {
  if (parsed.toolChanges !== undefined || parsed.materials.length < 2) return parsed
  const decoder = new TextDecoder(encoding)
  const counter = new ToolChangeCounter()
  for (let at = 0; at < file.size; at += SCAN_CHUNK) {
    counter.feed(decoder.decode(await readBytes(file.slice(at, at + SCAN_CHUNK)), { stream: true }))
  }
  return { ...parsed, toolChanges: counter.finish() }
}

export async function parseSlicedFile(file: File): Promise<ParsedSlice> {
  const name = file.name.toLowerCase()
  try {
    if (name.endsWith('.3mf')) return parse3mf(new Uint8Array(await readBytes(file)))
    if (name.endsWith('.gcode') || name.endsWith('.gco')) return await withToolChanges(file, 'utf-8', parseGcodeText(await readHeadAndTail(file, 'utf-8')))
    // .gx (FlashPrint): cabeçalho binário com miniatura seguido de G-code em texto
    if (name.endsWith('.gx')) return await withToolChanges(file, 'latin1', parseGcodeText(await readHeadAndTail(file, 'latin1')))
  } catch {
    return { materials: [], warnings: ['corrupt-file'] }
  }
  return { materials: [], warnings: ['unsupported-format'] }
}
