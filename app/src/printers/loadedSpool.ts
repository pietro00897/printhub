import { COLOR_SAME, colorDistance, findFilamentMatch } from '../filaments/match'
import type { Filament, PrinterLoad } from '../domain/types'
import type { SlicedFile } from '../sliced/slicedClient'
import type { SpoolView } from '../stock/stock'

export type FillSource = 'loaded' | 'part' | 'guess'

export interface ToolFill {
  filamentId: string
  /** só vem preenchido quando o rolo veio do que está carregado na impressora */
  spoolId: string | null
  source: FillSource | null
}

export const slotLabel = (tool: number, ifs: boolean): string => (ifs ? `Slot ${tool + 1}` : 'Bico')

export function fillNote(source: FillSource | null, tool: number, ifs: boolean): string | null {
  if (source === 'loaded') return `Rolo carregado no ${slotLabel(tool, ifs)}`
  if (source === 'guess') return 'Palpite pelo arquivo fatiado'
  return null
}

/** minúsculas, sem ponto inicial e sem extensão de arquivo fatiado (.gcode, .gx, .3mf, .gcode.3mf). */
export function normalizeFileName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/^\./, '')
    .replace(/(\.gcode\.3mf|\.gcode|\.gx|\.3mf)$/, '')
}

/** Fatiado mais recente cujo arquivo ou projeto tem o mesmo nome normalizado do histórico. */
export function findSlicedMatch(files: SlicedFile[], fileName: string): SlicedFile | undefined {
  const want = normalizeFileName(fileName)
  if (!want) return undefined
  return files
    .filter((f) => normalizeFileName(f.fileName) === want || (!!f.projectName && normalizeFileName(f.projectName) === want))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0]
}

/** Filamento por ferramenta a partir do fatiado; só preenche quando o cadastro tem um igual ('' = deixa vazio). */
export function guessFilaments(file: SlicedFile | undefined, tools: number[], filaments: Filament[]): string[] {
  return tools.map((tool) => {
    const m = file?.materials.find((x) => x.tool === tool)
    if (!m || !m.type) return ''
    const match = findFilamentMatch({ type: m.type, colorHex: m.colorHex ?? undefined }, filaments)
    if (match.kind === 'igual') return match.filament.id
    // O fatiado não traz marca, então o casador nunca devolve 'igual'. Um único candidato do mesmo tipo
    // e da mesma cor (qualquer marca) conta como igual; mais de um = ambíguo, fica vazio.
    if (match.kind === 'parecidos' && m.colorHex) {
      const hex = m.colorHex
      const same = match.candidates.filter((f) => colorDistance(f.colorHex, hex) <= COLOR_SAME)
      if (same.length === 1) return same[0].id
    }
    return ''
  })
}

/**
 * Prioridade por ferramenta: (a) rolo carregado na impressora, (b) filamento da peça do orçamento,
 * (c) palpite do fatiado, (d) manual (filamentId '').
 */
export function resolveFills(input: {
  printerId: string
  tools: number[]
  loads: PrinterLoad[]
  views: SpoolView[]
  /** filamento da peça por posição ('' = nada) */
  partFilamentIds: string[]
  /** palpite por posição ('' = nada) */
  guessFilamentIds: string[]
}): ToolFill[] {
  return input.tools.map((tool, i) => {
    const load = input.loads.find((l) => !l.deleted && l.printerId === input.printerId && l.tool === tool)
    const view = load ? input.views.find((v) => v.spool.id === load.spoolId && v.spool.status === 'active') : undefined
    if (view) return { filamentId: view.spool.filamentId, spoolId: view.spool.id, source: 'loaded' }
    if (input.partFilamentIds[i]) return { filamentId: input.partFilamentIds[i], spoolId: null, source: 'part' }
    if (input.guessFilamentIds[i]) return { filamentId: input.guessFilamentIds[i], spoolId: null, source: 'guess' }
    return { filamentId: '', spoolId: null, source: null }
  })
}
