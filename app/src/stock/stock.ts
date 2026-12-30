import type { CostSettings, Filament, Location, QuoteMaterial, Spool, SpoolEvent } from '../domain/types'

const BASE_KINDS = new Set(['create', 'weigh', 'adjust'])

// Limitação: a ordem usa o relógio de cada aparelho. Eventos datados no futuro (relógio adiantado)
// são tratados como "agora" e perdem o desempate para eventos de fato recentes.
function timeKey(e: SpoolEvent, now: number): { at: number; future: boolean } {
  const at = Date.parse(e.at)
  return at > now ? { at: now, future: true } : { at, future: false }
}

function byTime(now: number) {
  return (a: SpoolEvent, b: SpoolEvent): number => {
    const ka = timeKey(a, now)
    const kb = timeKey(b, now)
    return ka.at - kb.at || Number(kb.future) - Number(ka.future) || Date.parse(a.updatedAt) - Date.parse(b.updatedAt) || 0
  }
}

// Restante derivado dos eventos (spec 3.1). null se não existe nenhuma base (create/weigh/adjust).
export function spoolRemaining(events: SpoolEvent[], now: number = Date.now()): number | null {
  const cmp = byTime(now)
  const live = events.filter((e) => !e.deleted).sort(cmp)
  let baseIndex = -1
  for (let i = live.length - 1; i >= 0; i--) {
    if (BASE_KINDS.has(live[i].kind) && live[i].netG !== null) {
      baseIndex = i
      break
    }
  }
  if (baseIndex < 0) return null
  const base = live[baseIndex]
  let remaining = base.netG as number
  for (const e of live) {
    // Empate exato com a base conta como depois: cadastro + consumo no mesmo milissegundo não pode perder o consumo.
    if (e.kind === 'consume' && e.deltaG !== null && cmp(e, base) >= 0) remaining -= e.deltaG
  }
  return remaining
}

export const netFromGross = (grossG: number, tareG: number): number => Math.max(0, grossG - tareG)

export function nextSpoolCode(existing: string[]): string {
  let max = 0
  for (const code of existing) {
    const m = /^R-(\d+)$/.exec(code)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `R-${String(max + 1).padStart(3, '0')}`
}

const codeCollator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' })
/** Ordem natural de códigos de rolo: "R-2" antes de "R-10"; sem diferença de maiúsculas. */
export const compareCodes = (a: string, b: string): number => codeCollator.compare(a.trim(), b.trim())

export function duplicateCodes(spools: Spool[]): Set<string> {
  const seen = new Set<string>()
  const dup = new Set<string>()
  for (const s of spools) {
    if (seen.has(s.code)) dup.add(s.code)
    seen.add(s.code)
  }
  return dup
}

export interface SpoolView {
  spool: Spool
  remainingG: number
  pct: number
}

export function buildSpoolViews(spools: Spool[], events: SpoolEvent[]): SpoolView[] {
  const bySpool = new Map<string, SpoolEvent[]>()
  for (const e of events) {
    const list = bySpool.get(e.spoolId)
    if (list) list.push(e)
    else bySpool.set(e.spoolId, [e])
  }
  return spools.map((spool) => {
    const list = bySpool.get(spool.id) ?? []
    // Sem base (evento create perdido): parte do inicial e subtrai os consumos
    const raw = spoolRemaining(list) ?? spool.initialNetG - list.reduce((sum, e) => (!e.deleted && e.kind === 'consume' ? sum + (e.deltaG ?? 0) : sum), 0)
    const remainingG = Math.max(0, raw)
    const pct = spool.initialNetG > 0 ? Math.min(1, remainingG / spool.initialNetG) : 0
    return { spool, remainingG, pct }
  })
}

// Todo filamento com algum rolo (qualquer status) aparece; 0 quando não sobra rolo ativo.
export function stockByFilament(views: SpoolView[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const v of views) {
    const active = v.spool.status === 'active' ? v.remainingG : 0
    m.set(v.spool.filamentId, (m.get(v.spool.filamentId) ?? 0) + active)
  }
  return m
}

// Local do aparelho só vale se existe e não está arquivado
export function usableLocationId(locations: Location[], id: string | null | undefined): string | null {
  return id && locations.some((l) => l.id === id && !l.archived) ? id : null
}

export const lowStockOf = (s: CostSettings): number => s.lowStockG ?? 150

export const isLowStock = (remainingG: number, settings: CostSettings): boolean => remainingG < lowStockOf(settings)

export interface Allocation {
  filamentId: string
  grams: number
  spoolId: string | null
  // posição do material na peça (id determinístico do consumo)
  index?: number
}

export function suggestAllocations(
  materials: QuoteMaterial[],
  copies: number,
  views: SpoolView[],
  deviceLocationId: string | null,
): Allocation[] {
  const out: Allocation[] = []
  for (const [index, m] of materials.entries()) {
    if (!(m.grams > 0)) continue
    const candidates = views
      .filter((v) => v.spool.status === 'active' && v.spool.filamentId === m.filamentId && v.remainingG > 0)
      .sort((a, b) => a.remainingG - b.remainingG)
    const local = deviceLocationId ? candidates.filter((v) => v.spool.locationId === deviceLocationId) : []
    const pick = local[0] ?? candidates[0]
    out.push({ filamentId: m.filamentId, grams: m.grams * copies, spoolId: pick ? pick.spool.id : null, index })
  }
  return out
}

/**
 * Custo por grama do rolo (centavos/g): o preço pago neste rolo quando existe; rolos antigos (sem preço próprio)
 * usam o preço atual do filamento. 0 se não há como saber.
 */
export function spoolCentsPerGram(spool: Spool, filament: Filament | undefined): number {
  if (spool.pricePaidCents !== undefined && spool.pricePaidCents > 0 && spool.initialNetG > 0) return spool.pricePaidCents / spool.initialNetG
  if (filament && filament.pricePaidCents > 0 && filament.spoolWeightG > 0) return filament.pricePaidCents / filament.spoolWeightG
  return 0
}

/** Preço sugerido para um rolo novo: o do filamento, proporcional ao peso líquido do rolo. */
export function defaultSpoolPriceCents(filament: Filament | undefined, netG: number): number {
  if (!filament || !(filament.spoolWeightG > 0) || !(netG > 0)) return 0
  return Math.round((filament.pricePaidCents * netG) / filament.spoolWeightG)
}

/** Valor e peso do que sobra nos rolos ativos (restante × custo por grama de cada rolo). */
export function stockValue(views: SpoolView[], filaments: Filament[]): { cents: number; grams: number } {
  const byId = new Map(filaments.map((f) => [f.id, f]))
  let cents = 0
  let grams = 0
  for (const v of views) {
    if (v.spool.status !== 'active') continue
    grams += v.remainingG
    cents += v.remainingG * spoolCentsPerGram(v.spool, byId.get(v.spool.filamentId))
  }
  return { cents: Math.round(cents), grams }
}
