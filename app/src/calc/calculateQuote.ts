import type { CalcBreakdown } from '../domain/types'
import { machineCost } from './machineCost'

export interface CalcInput {
  materials: { grams: number; pricePerKgCents: number }[]
  printHours: number
  laborHours: number
  quantity: number
  packagingCents: number
  shippingCents: number
  printer: { powerW: number; purchaseCents: number; lifeHours: number; maintenanceCentsPerHour: number }
  channel: { commissionPct: number; fixedFeeCents: number }
  energyCentsPerKwh: number
  laborCentsPerHour: number
  failureRatePct: number
  marginPct: number
  finalPriceCents?: number | null
}

/** Cálculo antigo de uma peça só (o app usa calculateQuoteItems); fica como referência nos testes. */
export class CalcError extends Error {}

export function calculateQuote(i: CalcInput): CalcBreakdown {
  if (i.channel.commissionPct >= 100) throw new CalcError('A comissão do canal precisa ser menor que 100%.')

  const { filament, energy, wear } = machineCost({
    materials: i.materials,
    printHours: i.printHours,
    printer: i.printer,
    energyCentsPerKwh: i.energyCentsPerKwh,
  })
  const labor = i.laborHours * i.laborCentsPerHour

  const unitCost = (filament + energy + wear + labor) * (1 + i.failureRatePct / 100)
  const totalCost = unitCost * i.quantity + i.packagingCents + i.shippingCents
  // Frete repassado sem margem (ver calculateQuoteItems).
  const suggested = ((totalCost - i.shippingCents) * (1 + i.marginPct / 100) + i.shippingCents + i.channel.fixedFeeCents) / (1 - i.channel.commissionPct / 100)

  const finalPrice = i.finalPriceCents ?? Math.round(suggested)
  const commission = (finalPrice * i.channel.commissionPct) / 100 + i.channel.fixedFeeCents
  const profit = finalPrice - totalCost - commission

  return {
    filamentCents: Math.round(filament),
    energyCents: Math.round(energy),
    wearCents: Math.round(wear),
    laborCents: Math.round(labor),
    unitCostCents: Math.round(unitCost),
    totalCostCents: Math.round(totalCost),
    suggestedPriceCents: Math.round(suggested),
    finalPriceCents: finalPrice,
    commissionCents: Math.round(commission),
    profitCents: Math.round(profit),
    effectiveMarginPct: totalCost - i.shippingCents > 0 ? (profit / (totalCost - i.shippingCents)) * 100 : 0,
  }
}
