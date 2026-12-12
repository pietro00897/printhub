import type { Filament } from '../domain/types'
import { formatBRL } from '../domain/money'
import { findFilamentMatch, normalizeBrand, normalizeText, normalizeType } from '../filaments/match'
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

/** Chave do filamento novo (marca|tipo|cor normalizados): linhas com a mesma chave viram um filamento só. */
export function filamentKey(r: PreviewRow): string {
  const n = r.newFilament
  return [normalizeBrand(n.brand), normalizeType(n.type), normalizeText(n.colorName)].join('|')
}

export interface PriceGroup {
  /** `new:<chave>` ou `existing:<id>`. */
  id: string
  isNew: boolean
  rows: PreviewRow[]
  lineNos: number[]
  /** Há mais de um R$/kg distinto entre as linhas. */
  conflict: boolean
  /** Todas as linhas têm o mesmo peso (os textos falam em R$ do carretel; senão, em R$/kg). */
  sameWeight: boolean
  /** Peso do carretel do filamento: o cadastrado (existente) ou o da primeira linha (novo). */
  spoolWeightG: number
  /** R$/kg (centavos, arredondado) de cada linha, por chave. */
  perKg: Map<string, number>
  maxPerKg: number
  /** Linha de maior R$/kg (a primeira, em empate). */
  maxRow: PreviewRow
  /** Preço que o filamento grava: o do maior R$/kg, no peso do carretel. */
  effectiveCents: number
}

export interface PriceIndex {
  groups: PriceGroup[]
  byRow: Map<string, PriceGroup>
  conflicts: PriceGroup[]
  /** Chaves das linhas que estão num grupo em conflito. */
  conflictKeys: Set<string>
}

const perKgOf = (r: PreviewRow) => Math.round(((r.priceCents as number) * 1000) / r.netG)

/**
 * Agrupa as linhas que gravam o mesmo filamento (novos pela chave, existentes pelo id) e acha os preços conflitantes.
 * Fora do grupo: linhas "não entendi", sem filamento, sem preço ou com preço/peso inválido. Vale o MAIOR R$/kg.
 * A prévia e o serviço usam esta mesma função.
 */
export function priceConflicts(rows: PreviewRow[], filaments: Filament[]): PriceIndex {
  const map = new Map<string, PriceGroup['rows']>()
  for (const r of rows) {
    if (r.status === 'nao-entendi' || r.priceCents === null || !(r.priceCents > 0) || !(r.netG > 0)) continue
    let id: string | null = null
    if (r.choice === 'existing' && r.filamentId) id = `existing:${r.filamentId}`
    else if (r.choice === 'new') {
      const n = r.newFilament
      if (n.brand.trim() && n.type.trim() && n.colorName.trim()) id = `new:${filamentKey(r)}`
    }
    if (!id) continue
    const list = map.get(id)
    if (list) list.push(r)
    else map.set(id, [r])
  }
  const idx: PriceIndex = { groups: [], byRow: new Map(), conflicts: [], conflictKeys: new Set() }
  for (const [id, list] of map) {
    const isNew = id.startsWith('new:')
    const perKg = new Map(list.map((r) => [r.key, perKgOf(r)] as const))
    const maxRow = list.reduce((best, r) => ((perKg.get(r.key) as number) > (perKg.get(best.key) as number) ? r : best), list[0])
    const spoolWeightG = isNew ? list[0].netG : (filaments.find((f) => f.id === list[0].filamentId)?.spoolWeightG ?? list[0].netG)
    const effectiveCents = maxRow.netG === spoolWeightG ? (maxRow.priceCents as number) : Math.round(((maxRow.priceCents as number) * spoolWeightG) / maxRow.netG)
    const g: PriceGroup = {
      id, isNew, rows: list, lineNos: list.map((r) => r.lineNo), conflict: new Set(perKg.values()).size > 1,
      sameWeight: list.every((r) => r.netG === list[0].netG), spoolWeightG, perKg, maxPerKg: perKg.get(maxRow.key) as number, maxRow, effectiveCents,
    }
    idx.groups.push(g)
    for (const r of list) idx.byRow.set(r.key, g)
    if (g.conflict) {
      idx.conflicts.push(g)
      for (const r of list) idx.conflictKeys.add(r.key)
    }
  }
  return idx
}

/** Preço novo de um filamento existente. Com `index`, vale o do grupo (um por filamento); sem ele, só a própria linha. */
export function priceChange(row: PreviewRow, filaments: Filament[], index?: PriceIndex): { fromCents: number; toCents: number } | null {
  if (row.choice !== 'existing' || !row.filamentId || row.priceCents === null) return null
  const f = filaments.find((x) => x.id === row.filamentId)
  if (!f) return null
  const group = (index ?? priceConflicts([row], filaments)).byRow.get(row.key)
  const to = group ? group.effectiveCents : row.priceCents
  if (f.pricePaidCents === to) return null
  return { fromCents: f.pricePaidCents, toCents: to }
}

const joinPt = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} e ${xs[xs.length - 1]}`)

/** "1 e 3", "2, 4 e 5", "1, 3, 7 e mais 3". */
export function lineList(nos: number[]): string {
  if (nos.length <= 4) return joinPt(nos.map(String))
  return `${nos.slice(0, 3).join(', ')} e mais ${nos.length - 3}`
}

const priceText = (g: PriceGroup, r: PreviewRow) => (g.sameWeight ? formatBRL(r.priceCents as number) : `${formatBRL(g.perKg.get(r.key) as number)}/kg`)

/** Nota do grupo em conflito, igual em todas as linhas dele. */
export function groupNote(g: PriceGroup): string {
  const values = [...new Set(g.rows.map((r) => (g.sameWeight ? (r.priceCents as number) : (g.perKg.get(r.key) as number))))]
  const fmt = (v: number) => (g.sameWeight ? formatBRL(v) : `${formatBRL(v)}/kg`)
  const prices = values.length > 3 ? `${values.length} preços, de ${fmt(Math.min(...values))} a ${fmt(Math.max(...values))}` : joinPt(values.map(fmt))
  return `Preços diferentes para o mesmo filamento nas linhas ${lineList(g.lineNos)}: ${prices}. Se lançar assim, vale o maior, ${fmt(Math.max(...values))}.`
}

/** Texto do atalho de uma linha: iguala o grupo ao preço dela. */
export function shortcutLabel(g: PriceGroup, r: PreviewRow): string {
  return `Usar ${priceText(g, r)} nas ${g.rows.length} linhas`
}

/** Iguala o R$/kg do grupo ao de `source`: cada linha recebe o preço do próprio peso. */
export function applyGroupPrice(rows: PreviewRow[], g: PriceGroup, source: PreviewRow): { rows: PreviewRow[]; status: string } {
  const inGroup = new Set(g.rows.map((r) => r.key))
  const next = rows.map((r) => (inGroup.has(r.key) ? { ...r, priceCents: r.netG === source.netG ? source.priceCents : Math.round(((source.priceCents as number) * r.netG) / source.netG) } : r))
  return { rows: next, status: `Preço ${priceText(g, source)} aplicado às linhas ${lineList(g.lineNos)}.` }
}

/** Mudou a amostra de um filamento novo: as linhas do mesmo filamento seguem a cor. */
export function mirrorColor(rows: PreviewRow[], key: string, hex: string): { rows: PreviewRow[]; lineNos: number[] } {
  const src = rows.find((r) => r.key === key)
  if (!src || src.choice !== 'new' || src.status === 'nao-entendi') return { rows, lineNos: [] }
  const k = filamentKey(src)
  const sib = rows.filter((r) => r.choice === 'new' && r.status !== 'nao-entendi' && filamentKey(r) === k)
  if (sib.length < 2) return { rows, lineNos: [] }
  const keys = new Set(sib.map((r) => r.key))
  return { rows: rows.map((r) => (keys.has(r.key) ? { ...r, newFilament: { ...r.newFilament, colorHex: hex, colorEstimated: false } } : r)), lineNos: sib.map((r) => r.lineNo) }
}

/** Na leitura, as linhas do mesmo filamento novo assumem a amostra da primeira (o que se vê é o que grava). */
export function unifyColors(rows: PreviewRow[]): PreviewRow[] {
  const first = new Map<string, PreviewRow>()
  for (const r of rows) {
    if (r.choice !== 'new' || r.status === 'nao-entendi') continue
    const k = filamentKey(r)
    if (!first.has(k)) first.set(k, r)
  }
  return rows.map((r) => {
    if (r.choice !== 'new' || r.status === 'nao-entendi') return r
    const f = first.get(filamentKey(r)) as PreviewRow
    if (f === r || (f.newFilament.colorHex === r.newFilament.colorHex && f.newFilament.colorEstimated === r.newFilament.colorEstimated)) return r
    return { ...r, newFilament: { ...r.newFilament, colorHex: f.newFilament.colorHex, colorEstimated: f.newFilament.colorEstimated } }
  })
}

/** Linha da barra: quantos filamentos têm preços diferentes no lote (vazia quando nenhum). */
export function priceConflictNotice(n: number): string {
  if (n <= 0) return ''
  return n === 1
    ? '1 filamento com preços diferentes no lote. Se lançar assim, vale o maior preço.'
    : `${n} filamentos com preços diferentes no lote. Se lançar assim, vale o maior preço de cada um.`
}

/** Linha que ainda pede olho: não entendida, com erro, ou "conferir" sem escolha ou com escolha automática. Escolha manual tira da lista. */
export function needsAttention(r: PreviewRow, conflictKeys?: ReadonlySet<string>): boolean {
  if (r.status === 'nao-entendi') return true
  if (conflictKeys?.has(r.key)) return true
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
