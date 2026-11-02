export const DEFAULT_FILL_PERCENT = 40
export const DEFAULT_GRAMS_PER_HOUR = 15
const DEFAULT_DENSITY = 1.24

const DENSITIES: [string, number][] = [
  ['pla', 1.24],
  ['petg', 1.27],
  ['abs', 1.04],
  ['asa', 1.07],
  ['tpu', 1.21],
]

/** g/cm³ pelo tipo do filamento; "PLA+" e "PLA Silk" contam como PLA. */
export function densityFor(type: string | undefined): number {
  const t = (type ?? '').trim().toLowerCase()
  return DENSITIES.find(([name]) => t.startsWith(name))?.[1] ?? DEFAULT_DENSITY
}

export function estimateFromVolume(a: { volumeCm3: number; density: number; fillPercent: number; gramsPerHour: number }): { grams: number; hours: number } {
  const grams = Math.round(a.volumeCm3 * a.density * (a.fillPercent / 100))
  return { grams, hours: grams / a.gramsPerHour }
}

export const fillPercentOf = (s: { estimateFillPercent?: number }): number => s.estimateFillPercent ?? DEFAULT_FILL_PERCENT

export const gramsPerHourOf = (p: { gramsPerHour?: number } | undefined): number =>
  p?.gramsPerHour && p.gramsPerHour > 0 ? p.gramsPerHour : DEFAULT_GRAMS_PER_HOUR
