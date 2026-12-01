import type { Filament } from '../domain/types'

/** Distância RGB máxima para duas cores serem consideradas a mesma. */
export const COLOR_SAME = 24
/** Distância RGB máxima para uma cor ser considerada "perto" (candidata). */
export const COLOR_NEAR = 80
/** Máximo de candidatos devolvidos. */
export const MAX_CANDIDATES = 5

export function normalizeText(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

export const normalizeBrand = (s: string): string => normalizeText(s)

/** Chave do tipo: "+" vira " plus"; espaços e hífens são ignorados. */
export function normalizeType(s: string): string {
  return normalizeText(s.replace(/\+/g, ' plus')).replace(/[\s-]/g, '')
}

export function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function colorDistance(a: string, b: string): number {
  const ra = hexToRgb(a)
  const rb = hexToRgb(b)
  if (!ra || !rb) return Number.POSITIVE_INFINITY
  return Math.hypot(ra[0] - rb[0], ra[1] - rb[1], ra[2] - rb[2])
}

export interface FilamentQuery {
  brand?: string
  type?: string
  colorName?: string
  colorHex?: string
}

export type FilamentMatch =
  | { kind: 'igual'; filament: Filament; candidates: Filament[] }
  | { kind: 'parecidos'; candidates: Filament[] }
  | { kind: 'novo'; candidates: [] }

const isActive = (f: Filament) => !f.archived && !f.deleted

export function findFilamentMatch(query: FilamentQuery, filaments: Filament[], _opts?: Record<string, never>): FilamentMatch {
  const type = query.type ? normalizeType(query.type) : ''
  const brand = query.brand ? normalizeBrand(query.brand) : ''
  const name = query.colorName ? normalizeText(query.colorName) : ''
  const hex = query.colorHex ?? ''

  const info = (f: Filament) => {
    const dist = hex && f.colorHex ? colorDistance(f.colorHex, hex) : Number.POSITIVE_INFINITY
    const sameName = !!name && !!f.colorName && normalizeText(f.colorName) === name
    // cor "casa": nome igual (ambos têm nome) ou distância <= COLOR_SAME (ambos têm hex)
    const same = sameName || dist <= COLOR_SAME
    // cor "perto": nome igual ou distância <= COLOR_NEAR
    const near = sameName || dist <= COLOR_NEAR
    const sameBrand = !!brand && normalizeBrand(f.brand) === brand
    return { f, dist, same, near, sameBrand }
  }
  type Info = ReturnType<typeof info>

  const sameType = type ? filaments.filter(isActive).filter((f) => normalizeType(f.type) === type).map(info) : []
  const cands = sameType.filter((i) => i.sameBrand || i.near)
  if (!cands.length) return { kind: 'novo', candidates: [] }

  const exact = cands.filter((i) => i.sameBrand && i.same)
  const rank = (a: Info, b: Info) =>
    Number(b.sameBrand && b.same) - Number(a.sameBrand && a.same) || Number(b.sameBrand) - Number(a.sameBrand) || a.dist - b.dist
  const sorted = [...cands].sort(rank).slice(0, MAX_CANDIDATES).map((i) => i.f)

  if (exact.length === 1) return { kind: 'igual', filament: exact[0].f, candidates: sorted }
  return { kind: 'parecidos', candidates: sorted }
}
