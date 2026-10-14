// Cópia fiel de cloud/supabase/functions/_shared/market/stats.ts. Mantenha as duas iguais.
import type { PriceSummary } from '../types'

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

export function summarize(prices: number[]): PriceSummary | null {
  const sorted = prices.filter((p) => Number.isFinite(p) && p > 0).sort((a, b) => a - b)
  if (!sorted.length) return null
  let kept = sorted
  if (sorted.length >= 4) {
    const q1 = quantile(sorted, 0.25)
    const q3 = quantile(sorted, 0.75)
    const iqr = q3 - q1
    kept = sorted.filter((p) => p >= q1 - 1.5 * iqr && p <= q3 + 1.5 * iqr)
  }
  return { minCents: kept[0], medianCents: Math.round(quantile(kept, 0.5)), maxCents: kept[kept.length - 1], count: kept.length }
}
