import type { CostSettings, QuoteMaterial, Spool, SpoolEvent } from '../domain/types'

const BASE_KINDS = new Set(['create', 'weigh', 'adjust'])

function byTime(a: SpoolEvent, b: SpoolEvent): number {
  const d = Date.parse(a.at) - Date.parse(b.at)
  return d || Date.parse(a.updatedAt) - Date.parse(b.updatedAt) || 0
}

// Restante derivado dos eventos (spec 3.1). null se não existe nenhuma base (create/weigh/adjust).
export function spoolRemaining(events: SpoolEvent[]): number | null {
  const live = events.filter((e) => !e.deleted).sort(byTime)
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
    if (e.kind === 'consume' && e.deltaG !== null && byTime(e, base) > 0) remaining -= e.deltaG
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
    const raw = spoolRemaining(bySpool.get(spool.id) ?? []) ?? spool.initialNetG
    const remainingG = Math.max(0, raw)
    const pct = spool.initialNetG > 0 ? Math.min(1, remainingG / spool.initialNetG) : 0
    return { spool, remainingG, pct }
  })
}

export function stockByFilament(views: SpoolView[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const v of views) {
    if (v.spool.status !== 'active') continue
    m.set(v.spool.filamentId, (m.get(v.spool.filamentId) ?? 0) + v.remainingG)
  }
  return m
}

export const lowStockOf = (s: CostSettings): number => s.lowStockG ?? 150

export const isLowStock = (remainingG: number, settings: CostSettings): boolean => remainingG < lowStockOf(settings)

export interface Allocation {
  filamentId: string
  grams: number
  spoolId: string | null
}

export function suggestAllocations(
  materials: QuoteMaterial[],
  copies: number,
  views: SpoolView[],
  deviceLocationId: string | null,
): Allocation[] {
  const out: Allocation[] = []
  for (const m of materials) {
    if (!(m.grams > 0)) continue
    const candidates = views
      .filter((v) => v.spool.status === 'active' && v.spool.filamentId === m.filamentId && v.remainingG > 0)
      .sort((a, b) => a.remainingG - b.remainingG)
    const local = deviceLocationId ? candidates.filter((v) => v.spool.locationId === deviceLocationId) : []
    const pick = local[0] ?? candidates[0]
    out.push({ filamentId: m.filamentId, grams: m.grams * copies, spoolId: pick ? pick.spool.id : null })
  }
  return out
}
