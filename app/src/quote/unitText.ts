import { formatBRL } from '../domain/money'

/** "R$ 1,91" por unidade; com "≈" quando o total não se divide certinho em centavos (ex.: R$ 19,13 / 10). */
export function unitPriceText(totalCents: number, quantity: number): string {
  const unit = Math.round(totalCents / quantity)
  return `${unit * quantity === totalCents ? '' : '≈ '}${formatBRL(unit)}`
}
