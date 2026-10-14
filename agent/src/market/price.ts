/** "R$ 1.234,56" → 123456. Retorna null se não houver um valor válido. */
export function parseBrlCents(text: string): number | null {
  const m = /(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?/.exec(text.replace(/\s/g, ''))
  if (!m) return null
  const reais = Number(m[1].replace(/\./g, ''))
  const cents = m[2] ? Number(m[2].padEnd(2, '0')) : 0
  const total = reais * 100 + cents
  return Number.isFinite(total) && total > 0 ? total : null
}

export function absoluteUrl(href: string, base: string): string {
  try {
    return new URL(href, base).toString()
  } catch {
    return href
  }
}
