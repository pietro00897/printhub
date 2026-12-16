import { strFromU8, unzipSync } from 'fflate'
import { countToolChanges, parseGcodeText } from './gcode'
import type { ParsedMaterial, ParsedSlice } from './types'

function readPrinterModel(files: Record<string, Uint8Array>): string | undefined {
  const raw = files['Metadata/project_settings.config']
  if (!raw) return undefined
  try {
    const json = JSON.parse(strFromU8(raw)) as { printer_model?: unknown }
    return typeof json.printer_model === 'string' ? json.printer_model : undefined
  } catch {
    return undefined
  }
}

export function parse3mf(bytes: Uint8Array): ParsedSlice {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes)
  } catch {
    return { materials: [], warnings: ['corrupt-file'] }
  }

  const info = files['Metadata/slice_info.config']
  if (info) {
    const doc = new DOMParser().parseFromString(strFromU8(info), 'application/xml')
    let seconds = 0
    let hasTime = false
    const byId = new Map<string, ParsedMaterial>()
    for (const plate of Array.from(doc.getElementsByTagName('plate'))) {
      for (const md of Array.from(plate.getElementsByTagName('metadata'))) {
        if (md.getAttribute('key') === 'prediction') {
          seconds += Number(md.getAttribute('value') ?? 0)
          hasTime = true
        }
      }
      for (const f of Array.from(plate.getElementsByTagName('filament'))) {
        const id = f.getAttribute('id') ?? String(byId.size + 1)
        const prev = byId.get(id)
        const n = Number(id)
        byId.set(id, {
          tool: prev?.tool ?? (Number.isInteger(n) && n >= 1 ? n - 1 : byId.size),
          grams: Math.round(((prev?.grams ?? 0) + Number(f.getAttribute('used_g') ?? 0)) * 100) / 100,
          type: f.getAttribute('type') ?? undefined,
          colorHex: f.getAttribute('color') ?? undefined,
        })
      }
    }
    const materials = [...byId.values()].filter((m) => (m.grams ?? 0) > 0)
    const warnings: string[] = []
    if (!hasTime) warnings.push('hours-not-found')
    if (!materials.length) warnings.push('grams-not-found')
    // O G-code embutido (gcode.3mf) traz as trocas; o slice_info.config não.
    const plates = Object.keys(files).filter((n) => /^Metadata\/plate_\d+\.gcode$/.test(n))
    const toolChanges = materials.length > 1 && plates.length ? plates.reduce((sum, n) => sum + countToolChanges(strFromU8(files[n])), 0) : undefined
    return { hours: hasTime ? seconds / 3600 : undefined, materials, printerModel: readPrinterModel(files), ...(toolChanges !== undefined && { toolChanges }), warnings }
  }

  const gcodeName = Object.keys(files).find((n) => /^Metadata\/plate_\d+\.gcode$/.test(n))
  if (gcodeName) return parseGcodeText(strFromU8(files[gcodeName]), { fullText: true })

  return { materials: [], warnings: ['not-sliced'] }
}
