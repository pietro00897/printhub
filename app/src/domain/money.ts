const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

export function formatBRL(cents: number): string {
  return brl.format(Math.round(cents) / 100)
}

export function parseBRL(input: string): number | null {
  const cleaned = input.replace(/R\$|\s/g, '')
  if (!cleaned) return null
  const dotsAreThousands = !cleaned.includes(',') && /^\d{1,3}(\.\d{3})+$/.test(cleaned)
  const normalized =
    cleaned.includes(',') || dotsAreThousands ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned
  const value = Number(normalized)
  return Number.isFinite(value) ? Math.round(value * 100) : null
}

export function pricePerKgCents(pricePaidCents: number, spoolWeightG: number): number {
  return spoolWeightG > 0 ? (pricePaidCents / spoolWeightG) * 1000 : 0
}
