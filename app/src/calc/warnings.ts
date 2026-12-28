import type { CalcBreakdown } from '../domain/types'
import type { CalcInput } from './calculateQuote'

export type WarningCode = 'no-materials' | 'zero-grams' | 'zero-filament-price' | 'zero-hours' | 'long-print' | 'negative-margin' | 'discount-loss'

export const WARNING_LABELS: Record<WarningCode, string> = {
  'no-materials': 'Nenhum filamento informado.',
  'zero-grams': 'Há filamento com 0 g.',
  'zero-filament-price': 'Há filamento sem preço cadastrado.',
  'zero-hours': 'Tempo de impressão zerado.',
  'long-print': 'Impressão com mais de 200 h: confira o tempo.',
  'negative-margin': 'Com esse preço você tem prejuízo.',
  'discount-loss': 'Com esse desconto você tem prejuízo.',
}

export function findWarnings(i: Pick<CalcInput, 'materials' | 'printHours'>, b: CalcBreakdown): WarningCode[] {
  const w: WarningCode[] = []
  if (i.materials.length === 0) w.push('no-materials')
  if (i.materials.some((m) => m.grams <= 0)) w.push('zero-grams')
  if (i.materials.some((m) => m.pricePerKgCents <= 0)) w.push('zero-filament-price')
  if (i.printHours <= 0) w.push('zero-hours')
  if (i.printHours > 200) w.push('long-print')
  if (b.profitCents < 0) w.push(b.discountCents ? 'discount-loss' : 'negative-margin')
  return w
}
