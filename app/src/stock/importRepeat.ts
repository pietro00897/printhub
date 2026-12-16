import type { Filament, Spool } from '../domain/types'
import { normalizeBrand, normalizeText, normalizeType } from '../filaments/match'
import { filamentKey, type PreviewRow } from './importPreview'

// IA7: a mesma lista lançada de novo cria outro lote e dobra os carretéis (o id fixo só protege o mesmo lote).
// Antes do "Lançar", compara a prévia com os lotes lançados nos últimos dias.

export const REPEAT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000

export interface RepeatedBatch {
  batchId: string
  at: string
  firstCode: string
  lastCode: string
  spools: number
}

const keyOf = (f: Pick<Filament, 'brand' | 'type' | 'colorName'>) =>
  [normalizeBrand(f.brand), normalizeType(f.type), normalizeText(f.colorName)].join('|')

const batchOf = (spoolId: string): string | null => /^import:([^:]+):/.exec(spoolId)?.[1] ?? null

/** filamento|peso → carretéis */
type Signature = Map<string, number>

const add = (sig: Signature, k: string, n: number) => sig.set(k, (sig.get(k) ?? 0) + n)

function sameSignature(a: Signature, b: Signature): boolean {
  if (a.size !== b.size) return false
  for (const [k, n] of a) if (b.get(k) !== n) return false
  return true
}

/**
 * Lote recente (outro batchId, dentro da janela) com os mesmos filamentos, pesos e quantidades da prévia.
 * O preço não entra: o carretel não guarda preço, e repetir a lista é o caso que importa.
 */
export function findRepeatedBatch(
  rows: PreviewRow[],
  spools: Spool[],
  filaments: Filament[],
  currentBatchId: string,
  now: Date = new Date(),
  windowMs: number = REPEAT_WINDOW_MS,
): RepeatedBatch | null {
  if (!rows.length) return null
  const byId = new Map(filaments.map((f) => [f.id, f]))

  const mine: Signature = new Map()
  for (const r of rows) {
    const f = r.choice === 'existing' ? byId.get(r.filamentId ?? '') : null
    const k = f ? keyOf(f) : r.choice === 'new' ? filamentKey(r) : null
    if (!k) return null
    add(mine, `${k}|${r.netG}`, r.quantity)
  }

  const since = now.getTime() - windowMs
  const batches = new Map<string, Spool[]>()
  for (const s of spools) {
    const b = batchOf(s.id)
    if (!b || b === currentBatchId || s.deleted || Date.parse(s.createdAt) < since) continue
    batches.set(b, [...(batches.get(b) ?? []), s])
  }

  let found: RepeatedBatch | null = null
  for (const [batchId, list] of batches) {
    const sig: Signature = new Map()
    for (const s of list) {
      const f = byId.get(s.filamentId)
      if (!f) continue
      add(sig, `${keyOf(f)}|${s.initialNetG}`, 1)
    }
    if (!sameSignature(mine, sig)) continue
    const sorted = [...list].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
    const at = list.reduce((m, s) => (s.createdAt > m ? s.createdAt : m), '')
    if (!found || at > found.at) found = { batchId, at, firstCode: sorted[0].code, lastCode: sorted[sorted.length - 1].code, spools: list.length }
  }
  return found
}

/** IA7: a lista parece a mesma de um lançamento recente. */
export function repeatNotice(b: RepeatedBatch): string {
  const d = new Date(b.at)
  const day = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`
  const codes = b.firstCode === b.lastCode ? b.firstCode : `${b.firstCode} a ${b.lastCode}`
  return `Esta lista parece igual à lançada em ${day} (${codes}). Lançar de novo cria mais carretéis.`
}
