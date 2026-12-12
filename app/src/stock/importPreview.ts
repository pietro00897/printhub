import type { Filament } from '../domain/types'
import { findFilamentMatch } from '../filaments/match'
import { parseStockList, type ParsedStockHints } from './importList'

// Modelo da prévia do "Lançar lista". Independe do leitor: qualquer fonte (lista, IA) produz StockImportLine.

export interface StockImportLine {
  raw: string
  lineNo: number
  brand?: string
  type?: string
  colorName?: string
  colorHex?: string
  colorEstimated?: boolean
  quantity?: number
  netG?: number
  priceCents?: number
  /** Campos que o leitor não teve certeza; a linha não pode sair pronta com palpite. */
  uncertain?: Array<'quantity' | 'netG' | 'priceCents'>
  locationId?: string
  /** Sugestão de filamento existente (ex.: vinda da IA). */
  filamentId?: string
  ok: boolean
}

export type PreviewStatus = 'existe' | 'novo' | 'conferir' | 'nao-entendi'

export interface NewFilamentDraft {
  brand: string
  type: string
  colorName: string
  colorHex: string
  colorEstimated: boolean
}

export interface PreviewRow {
  /** Estável e único na prévia (o serviço usa para ids determinísticos). */
  key: string
  lineNo: number
  raw: string
  source: 'lista' | 'ia'
  status: PreviewStatus
  filamentId: string | null
  choice: 'existing' | 'new' | null
  candidates: string[]
  newFilament: NewFilamentDraft
  quantity: number
  netG: number
  priceCents: number | null
  locationId: string
  /** Filamento da linha "conferir" escolhido automaticamente (o mais parecido); some quando a pessoa mexe no select. */
  autoPicked: boolean
}

export interface PreviewContext {
  filaments: Filament[]
  defaultLocationId: string
  preselectConferir?: boolean
  source?: 'lista' | 'ia'
}

const DEFAULT_HEX = '#808080'
const DEFAULT_NET_G = 1000

const isActive = (f: Filament) => !f.archived && !f.deleted

export function hintsFromFilaments(filaments: Filament[]): ParsedStockHints {
  const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))]
  const active = filaments.filter(isActive)
  return { brands: uniq(active.map((f) => f.brand)), types: uniq(active.map((f) => f.type)), colorNames: uniq(active.map((f) => f.colorName)) }
}

export function nextRowKey(rows: PreviewRow[]): number {
  let max = -1
  for (const r of rows) {
    const m = /^row-(\d+)$/.exec(r.key)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return max + 1
}

function buildRow(line: StockImportLine, ctx: PreviewContext, key: string): PreviewRow {
  const row: PreviewRow = {
    key, lineNo: line.lineNo, raw: line.raw, source: ctx.source ?? 'lista', status: 'nao-entendi', filamentId: null, choice: null, candidates: [],
    newFilament: { brand: '', type: '', colorName: '', colorHex: DEFAULT_HEX, colorEstimated: false },
    quantity: 1, netG: DEFAULT_NET_G, priceCents: null, locationId: line.locationId ?? ctx.defaultLocationId, autoPicked: false,
  }
  if (!line.ok) return row

  row.newFilament = {
    brand: line.brand ?? '', type: line.type ?? '', colorName: line.colorName ?? '', colorHex: line.colorHex ?? DEFAULT_HEX,
    colorEstimated: line.colorHex ? !!line.colorEstimated : true,
  }
  row.quantity = line.quantity ?? 1
  row.priceCents = line.priceCents ?? null

  const suggested = line.filamentId ? ctx.filaments.find((f) => f.id === line.filamentId && isActive(f)) : undefined
  const match = findFilamentMatch({ brand: line.brand, type: line.type, colorName: line.colorName, colorHex: line.colorHex }, ctx.filaments)
  row.candidates = match.candidates.map((f) => f.id)

  let existing: Filament | undefined
  if (suggested) {
    row.status = 'existe'
    existing = suggested
    if (!row.candidates.includes(suggested.id)) row.candidates.unshift(suggested.id)
  } else if (match.kind === 'igual') {
    row.status = 'existe'
    existing = match.filament
  } else if (match.kind === 'parecidos') {
    row.status = 'conferir'
    if (ctx.preselectConferir) {
      existing = match.candidates[0]
      row.autoPicked = !!existing
    }
  } else {
    row.status = 'novo'
    row.choice = 'new'
  }
  if (existing) {
    row.filamentId = existing.id
    row.choice = 'existing'
  }
  row.netG = line.netG ?? existing?.spoolWeightG ?? DEFAULT_NET_G
  return row
}

export function buildPreviewRows(lines: StockImportLine[], ctx: PreviewContext, startKey = 0): PreviewRow[] {
  return lines.map((l, i) => buildRow(l, ctx, `row-${startKey + i}`))
}

export function appendRows(rows: PreviewRow[], newRows: PreviewRow[]): PreviewRow[] {
  return [...rows, ...newRows]
}

export function rowErrors(row: PreviewRow): string[] {
  if (row.status === 'nao-entendi') return ['Linha não entendida.']
  const errors: string[] = []
  if (row.choice === null) errors.push('Escolha o filamento.')
  if (!Number.isInteger(row.quantity) || row.quantity < 1 || row.quantity > 50) errors.push('Use de 1 a 50.')
  if (!(row.netG > 0)) errors.push('Informe o peso em gramas.')
  if (row.choice === 'new') {
    if (row.priceCents === null || !(row.priceCents > 0)) errors.push('Informe o preço.')
    const n = row.newFilament
    if (!n.brand.trim() || !n.type.trim() || !n.colorName.trim()) errors.push('Informe marca, tipo e cor.')
  }
  if (row.choice === 'existing' && !row.filamentId) errors.push('Escolha o filamento.')
  return errors
}

export function priceChange(row: PreviewRow, filaments: Filament[]): { fromCents: number; toCents: number } | null {
  if (row.choice !== 'existing' || !row.filamentId || row.priceCents === null) return null
  const f = filaments.find((x) => x.id === row.filamentId)
  if (!f || f.pricePaidCents === row.priceCents) return null
  return { fromCents: f.pricePaidCents, toCents: row.priceCents }
}

/** Linha que ainda pede olho: não entendida, com erro, ou "conferir" sem escolha ou com escolha automática. Escolha manual tira da lista. */
export function needsAttention(r: PreviewRow): boolean {
  if (r.status === 'nao-entendi') return true
  if (rowErrors(r).length > 0) return true
  return r.status === 'conferir' && (r.choice === null || r.autoPicked)
}

export interface PreviewSummary {
  /** Linhas sem nenhum erro. */
  ready: number
  /** Linhas ainda sem filamento escolhido (conferir pendente). */
  conferir: number
  naoEntendi: number
  /** Carretéis das linhas prontas. */
  totalSpools: number
  /** Linhas só com erro de campo (fora conferir pendente e não entendidas). */
  withErrors: number
  /** Linhas "conferir" com filamento escolhido automaticamente (já contadas em `ready` quando sem erro). */
  autoPicked: number
}

export function previewSummary(rows: PreviewRow[]): PreviewSummary {
  const s: PreviewSummary = { ready: 0, conferir: 0, naoEntendi: 0, totalSpools: 0, withErrors: 0, autoPicked: 0 }
  for (const r of rows) {
    if (r.autoPicked && r.status === 'conferir') s.autoPicked++
    if (r.status === 'nao-entendi') s.naoEntendi++
    else if (r.choice === null) s.conferir++
    else if (rowErrors(r).length) s.withErrors++
    else {
      s.ready++
      s.totalSpools += r.quantity
    }
  }
  return s
}

/** "Ler de novo" de uma linha não entendida: mantém chave, número da linha e local. */
export function reparseRow(row: PreviewRow, text: string, ctx: PreviewContext): PreviewRow {
  const parsed = parseStockList(text, hintsFromFilaments(ctx.filaments))
  const first = parsed.lines[0]
  const line: StockImportLine = first
    ? { ...first, raw: text.trim(), lineNo: row.lineNo, locationId: row.locationId }
    : { raw: text.trim(), lineNo: row.lineNo, ok: false }
  return buildRow(line, { ...ctx, defaultLocationId: row.locationId }, row.key)
}

export const NEW_FILAMENT = '__new'

/** Troca do select de filamento: '' = sem escolha, NEW_FILAMENT = criar, senão o id. Zera `autoPicked`. */
export function pickFilament(row: PreviewRow, value: string): PreviewRow {
  if (value === '') return { ...row, filamentId: null, choice: null, autoPicked: false }
  if (value === NEW_FILAMENT) return { ...row, filamentId: null, choice: 'new', autoPicked: false }
  return { ...row, filamentId: value, choice: 'existing', autoPicked: false }
}

/** Frase do resumo antes de lançar (vazia quando não há nenhuma). */
export function autoPickedNotice(n: number): string {
  if (n <= 0) return ''
  return n === 1
    ? '1 linha com filamento escolhido automaticamente. Confira antes de lançar.'
    : `${n} linhas com filamento escolhido automaticamente. Confira antes de lançar.`
}
