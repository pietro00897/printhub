import { newId } from '../domain/ids'
import type { PrinterProfile, QuoteMaterial } from '../domain/types'
import { readBytes, parseSlicedFile } from '../parser/parseSlicedFile'
import type { ParsedSlice } from '../parser/types'
import { ChunkLoadError, loadChunk } from '../platform/loadChunk'
import type { ModelKind } from '../viewer/loadModel'
import { densityFor, estimateFromVolume, fillPercentOf, gramsPerHourOf } from './estimate'
import { matchFilament, type QuoteContext } from './form'

export const IMPORT_ACCEPT = '.gcode,.gco,.gx,.3mf,.stl,.obj'

const CHUNK_ERROR = 'Não foi possível calcular o volume. Verifique a conexão e tente de novo.'
const READ_ERROR = 'Não consegui ler este arquivo.'
const UNSUPPORTED = 'Este tipo de arquivo não é aceito.'
const NO_ESTIMATE = 'Não deu para estimar — informe o peso.'

export interface ImportRow {
  id: string
  file: File
  name: string
  quantity: number
  kind: 'sliced' | 'model' | 'error'
  parsed?: ParsedSlice
  volumeCm3?: number
  /** Gramas por unidade. */
  materials: QuoteMaterial[]
  /** Horas por unidade. */
  hours: number
  estimated: boolean
  message?: string
  /** O filamento do arquivo fatiado nao casou com nenhum do estoque: usamos o padrao. */
  filamentUnmatched?: boolean
}

/** Nome sugerido a partir do arquivo: sem extensão e com _ e - virando espaço ("suporte_vizinho.gcode" → "suporte vizinho"). */
export const baseName = (name: string) =>
  name
    .replace(/(\.gcode)?\.(gcode|gco|gx|3mf|stl|obj)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || name
const defaultFilamentId = (ctx: QuoteContext) => ctx.filaments.find((f) => !f.archived)?.id ?? ''

function estimateModel(volumeCm3: number | undefined, filamentId: string, ctx: QuoteContext, printer: PrinterProfile | undefined = ctx.printers[0]): { grams: number; hours: number; message?: string } {
  if (typeof volumeCm3 !== 'number' || !Number.isFinite(volumeCm3) || volumeCm3 <= 0) return { grams: 0, hours: 0, message: NO_ESTIMATE }
  const filament = ctx.filaments.find((f) => f.id === filamentId)
  return estimateFromVolume({
    volumeCm3,
    density: densityFor(filament?.type),
    fillPercent: fillPercentOf(ctx.settings),
    gramsPerHour: gramsPerHourOf(printer),
  })
}

/** A linha vira "sliced" com os valores exatos do arquivo fatiado (ou do agente). */
export function rowFromParsed(row: ImportRow, parsed: ParsedSlice, ctx: QuoteContext): ImportRow {
  const fallback = defaultFilamentId(ctx)
  let filamentUnmatched = false
  const materials = parsed.materials
    .filter((m) => (m.grams ?? 0) > 0)
    .map((m) => {
      const match = matchFilament(m, ctx.filaments)
      if (!match) filamentUnmatched = true
      return { filamentId: match?.id ?? fallback, grams: m.grams! }
    })
  return {
    ...row,
    kind: 'sliced',
    parsed,
    materials: materials.length ? materials : [{ filamentId: fallback, grams: 0 }],
    hours: parsed.hours ?? 0,
    estimated: false,
    message: undefined,
    filamentUnmatched: filamentUnmatched || undefined,
  }
}

/** Troca o filamento da linha; no modelo cru, recalcula peso e tempo pela densidade nova. */
export function reestimateRow(row: ImportRow, filamentId: string, ctx: QuoteContext, printer?: PrinterProfile): ImportRow {
  if (row.kind === 'model') {
    const est = estimateModel(row.volumeCm3, filamentId, ctx, printer)
    return { ...row, materials: [{ filamentId, grams: est.grams }], hours: est.hours, message: est.message }
  }
  if (row.materials.length === 1) return { ...row, materials: [{ ...row.materials[0], filamentId }], filamentUnmatched: undefined }
  return row
}

async function readModel(row: ImportRow, kind: ModelKind, ctx: QuoteContext, printer?: PrinterProfile): Promise<ImportRow> {
  // three só baixa aqui, na primeira importação de modelo
  const [{ loadModel }, { meshVolumeCm3 }] = await loadChunk(() => Promise.all([import('../viewer/loadModel'), import('../viewer/meshVolume')]))
  const loaded = loadModel(kind, await readBytes(row.file))
  const volumeCm3 = meshVolumeCm3(loaded.object)
  const filamentId = defaultFilamentId(ctx)
  const est = estimateModel(volumeCm3, filamentId, ctx, printer)
  return { ...row, kind: 'model', volumeCm3, materials: [{ filamentId, grams: est.grams }], hours: est.hours, estimated: true, message: est.message }
}

export async function readImportFile(file: File, ctx: QuoteContext, id: string = newId(), printer?: PrinterProfile): Promise<ImportRow> {
  const base: ImportRow = { id, file, name: baseName(file.name), quantity: 1, kind: 'error', materials: [], hours: 0, estimated: false }
  const fail = (message: string): ImportRow => ({ ...base, message })
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? ''
  try {
    if (ext === 'stl' || ext === 'obj') return await readModel(base, ext, ctx, printer)
    if (['gcode', 'gco', 'gx', '3mf'].includes(ext)) {
      const parsed = await parseSlicedFile(file)
      if (parsed.warnings.includes('not-sliced')) return await readModel(base, '3mf', ctx, printer)
      if (parsed.warnings.includes('corrupt-file') || parsed.warnings.includes('unsupported-format')) return fail(READ_ERROR)
      // Nem tempo nem peso: não é um fatiamento que dê para usar.
      if (parsed.hours === undefined && !parsed.materials.some((m) => (m.grams ?? 0) > 0)) return fail(READ_ERROR)
      return rowFromParsed(base, parsed, ctx)
    }
    return fail(UNSUPPORTED)
  } catch (e) {
    return fail(e instanceof ChunkLoadError ? CHUNK_ERROR : READ_ERROR)
  }
}

export const readImportFiles = (files: File[], ctx: QuoteContext): Promise<ImportRow[]> =>
  Promise.all(files.map((f) => readImportFile(f, ctx)))

/** Texto do rodapé (região de status) quando todas as linhas já foram lidas. */
export function importSummary(rows: ImportRow[]): string {
  const total = rows.length
  if (!total) return ''
  const errors = rows.filter((r) => r.kind === 'error').length
  if (errors === total) return 'Nenhum arquivo pode entrar no orçamento. Remova os com erro ou escolha outros.'
  const estimated = rows.filter((r) => r.estimated).length
  const parts: string[] = []
  if (estimated) parts.push(`${estimated} estimado${estimated > 1 ? 's' : ''}`)
  if (errors) parts.push(`${errors} com erro`)
  const head = `${total} ${total === 1 ? 'arquivo lido' : 'arquivos lidos'}`
  const tail = errors ? ` ${errors === 1 ? 'O com erro não entra.' : 'Os com erro não entram.'}` : ''
  return parts.length ? `${head}: ${parts.join(', ')}.${tail}` : `${head}.`
}
