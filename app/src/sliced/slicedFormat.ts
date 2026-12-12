import { formatHours } from '../domain/duration'

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const SOURCES: Record<string, string> = {
  'flash-studio': 'Flash Studio',
  orcaslicer: 'OrcaSlicer',
  folder: 'Pasta',
  moonraker: 'Moonraker',
}

export function formatGrams(g: number | null): string {
  return g != null && g > 0 ? `${Math.round(g)} g` : 'sem peso'
}

/** "52 g · 3h12 · 2 cores" (cores só quando há mais de um material). */
export function formatNumbers(grams: number | null, hours: number | null, materialCount: number): string {
  const parts = [formatGrams(grams), hours != null && hours > 0 ? formatHours(hours) : 'sem tempo']
  if (materialCount > 1) parts.push(`${materialCount} cores`)
  return parts.join(' · ')
}

export function formatSource(source: string): string {
  if (!source) return 'Pasta'
  return SOURCES[source] ?? source
}

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
const dayKey = (d: Date) => d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate()

/** "hoje, 14:32" / "ontem, 18:40" / "3 dez, 09:10" / "3 dez 2025". */
export function formatWhen(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  if (dayKey(d) === dayKey(now)) return `hoje, ${hhmm(d)}`
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (dayKey(d) === dayKey(yesterday)) return `ontem, ${hhmm(d)}`
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`
  return d.getFullYear() === now.getFullYear() ? `${base}, ${hhmm(d)}` : `${base} ${d.getFullYear()}`
}

export function fileExtension(fileName: string): string {
  const i = fileName.lastIndexOf('.')
  return i < 0 ? '' : fileName.slice(i + 1).toUpperCase()
}
