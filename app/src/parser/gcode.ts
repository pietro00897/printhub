import { parseDurationToHours } from '../domain/duration'
import type { ParsedMaterial, ParsedSlice } from './types'

const PLA_DENSITY_G_CM3 = 1.24
const DIAMETER_MM = 1.75

export function gramsFromMeters(meters: number): number {
  const areaMm2 = Math.PI * (DIAMETER_MM / 2) ** 2
  return meters * areaMm2 * PLA_DENSITY_G_CM3
}

function lastMatch(text: string, re: RegExp): string | undefined {
  let result: string | undefined
  for (const m of text.matchAll(re)) result = m[1].trim() || undefined
  return result
}

function splitList(value: string | undefined, sep: string): string[] {
  return value ? value.split(sep).map((s) => s.trim()) : []
}

/**
 * Conta trocas de filamento em G-code de Orca/Bambu/Flash Studio: cada `T0`..`T15` que muda a
 * ferramenta ativa (o primeiro T só carrega o filamento inicial). Aceita o texto em pedaços.
 */
export class ToolChangeCounter {
  count = 0
  private current = -1
  private carry = ''
  feed(chunk: string): void {
    const text = this.carry + chunk
    const lines = text.split(/\r?\n/)
    this.carry = lines.pop() ?? ''
    for (const line of lines) this.line(line)
  }
  finish(): number {
    if (this.carry) this.line(this.carry)
    this.carry = ''
    return this.count
  }
  private line(line: string): void {
    const m = /^T(\d{1,2})\b/.exec(line)
    if (!m) return
    const tool = Number(m[1])
    if (tool > 15) return // T255, T1000 etc. são marcadores internos da Bambu, não ferramentas
    if (this.current !== -1 && tool !== this.current) this.count++
    this.current = tool
  }
}

export function countToolChanges(text: string): number {
  const c = new ToolChangeCounter()
  c.feed(text)
  return c.finish()
}

/** Contagem declarada no cabeçalho (Orca/Prusa), quando existe. */
function declaredToolChanges(text: string): number | undefined {
  const v = lastMatch(text, /;\s*total (?:filament change|toolchanges)\s*[=:][ \t]*(\d+)/gi)
  return v === undefined ? undefined : Number(v)
}

export function parseGcodeText(text: string, opts: { fullText?: boolean } = {}): ParsedSlice {
  const warnings: string[] = []

  const orcaTime =
    lastMatch(text, /total estimated time:[ \t]*([^;\r\n]+)/g) ??
    lastMatch(text, /;\s*estimated printing time \(normal mode\)\s*=[ \t]*([^\r\n]+)/g)
  const curaSeconds = lastMatch(text, /^;TIME:(\d+)/gm)
  let hours = orcaTime ? parseDurationToHours(orcaTime) : curaSeconds ? Number(curaSeconds) / 3600 : undefined

  let materials: ParsedMaterial[] = []
  const grams = splitList(lastMatch(text, /;\s*filament used \[g\]\s*=[ \t]*([^\r\n]+)/g), ',').map(Number)
  if (grams.length && grams.every(Number.isFinite)) {
    const types = splitList(lastMatch(text, /;\s*filament_type\s*=[ \t]*([^\r\n]+)/g), ';')
    const colors = splitList(lastMatch(text, /;\s*filament_colou?r\s*=[ \t]*([^\r\n]+)/g), ';')
    materials = grams
      .map((g, i) => ({ grams: g, type: types[i] || undefined, colorHex: colors[i] || undefined, tool: i }))
      .filter((m) => m.grams > 0)
  } else {
    const meters = splitList(lastMatch(text, /^;Filament used:[ \t]*([^\r\n]+)/gm), ',').map((s) => parseFloat(s))
    if (meters.length && meters.every(Number.isFinite)) {
      materials = meters
        .map((m, i) => ({ grams: Math.round(gramsFromMeters(m) * 100) / 100, tool: i }))
        .filter((_, i) => meters[i] > 0)
      warnings.push('grams-estimated-from-length')
    }
  }

  const printerModel = (
    lastMatch(text, /;\s*printer_model\s*=[ \t]*([^\r\n]+)/g) ??
    lastMatch(text, /^;TARGET_MACHINE\.NAME:([^\r\n]+)/gm) ??
    lastMatch(text, /;\s*printer_settings_id\s*=[ \t]*([^\r\n]+)/g)
  )?.replace(/^"|"$/g, '')

  if (hours === undefined || !Number.isFinite(hours)) {
    hours = undefined
    warnings.push('hours-not-found')
  }
  if (!materials.length) warnings.push('grams-not-found')

  const toolChanges = declaredToolChanges(text) ?? (opts.fullText && materials.length > 1 ? countToolChanges(text) : undefined)

  return { hours, materials, printerModel, ...(toolChanges !== undefined && { toolChanges }), warnings }
}
