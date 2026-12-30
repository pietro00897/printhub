import type { QuoteDiscount } from '../domain/types'

/** Desconto em centavos sobre `listCents`: nunca negativo e nunca maior que o preço. */
export function discountCents(listCents: number, d: QuoteDiscount | null | undefined): number {
  if (!d || !(d.value > 0) || listCents <= 0) return 0
  const raw = d.kind === 'pct' ? (listCents * Math.min(100, d.value)) / 100 : d.value
  return Math.min(listCents, Math.max(0, Math.round(raw)))
}

/** Preço antes do desconto que, com o desconto, dá `finalCents` (para quem digita o preço final). */
export function listFromFinal(finalCents: number, d: QuoteDiscount | null | undefined): number {
  if (!d || !(d.value > 0)) return finalCents
  if (d.kind === 'pct') return d.value >= 100 ? finalCents : finalCents / (1 - d.value / 100)
  return finalCents + d.value
}

export type RoundMode = 'whole' | 'ninety'

/**
 * Arredonda o preço por unidade sempre para cima: "Inteiro" vai ao próximo real (21,41 → 22,00) e
 * ",90" ao próximo X,90 (21,41 → 21,90; 21,95 → 22,90). Valor que já está no ponto não muda.
 */
export function roundUpPrice(cents: number, mode: RoundMode): number {
  // Centavo fracionado (total digitado ÷ quantidade) conta como o centavo de cima.
  const c = Math.ceil(cents - 1e-6)
  if (mode === 'whole') return Math.ceil(c / 100) * 100
  const ninety = Math.floor(c / 100) * 100 + 90
  return ninety >= c ? ninety : ninety + 100
}

/** R$ por grama do pedido; null sem gramas. */
export function centsPerGram(priceCents: number, grams: number): number | null {
  return grams > 0 ? priceCents / grams : null
}
