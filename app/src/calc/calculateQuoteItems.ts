import type { QuoteItemsBreakdown } from '../domain/types'
import { CalcError } from './calculateQuote'
import { machineCost, type MachineInput } from './machineCost'

export interface CalcItemsInput {
  items: { id: string; quantity: number; laborHours: number; machine: MachineInput; unitPriceCents: number | null }[]
  packagingCents: number
  shippingCents: number
  channel: { commissionPct: number; fixedFeeCents: number }
  laborCentsPerHour: number
  failureRatePct: number
  marginPct: number
}

/** Divide `total` (centavos inteiros) pelas frações, sem sobrar nem faltar centavo (maiores restos). */
function splitCents(total: number, shares: number[]): number[] {
  const exact = shares.map((s) => total * s)
  const parts = exact.map(Math.floor)
  let left = total - parts.reduce((a, b) => a + b, 0)
  const order = exact.map((x, idx) => ({ idx, rest: x - Math.floor(x) })).sort((a, b) => b.rest - a.rest)
  for (let k = 0; left > 0 && order.length; k = (k + 1) % order.length, left--) parts[order[k].idx] += 1
  return parts
}

export function calculateQuoteItems(i: CalcItemsInput): QuoteItemsBreakdown {
  if (i.channel.commissionPct >= 100) throw new CalcError('A comissão do canal precisa ser menor que 100%.')
  const failure = 1 + i.failureRatePct / 100
  let filament = 0, energy = 0, wear = 0, labor = 0
  const costs = i.items.map((it) => {
    const qty = Math.max(1, it.quantity)
    const c = machineCost(it.machine)
    const l = it.laborHours * i.laborCentsPerHour
    filament += c.filament * qty
    energy += c.energy * qty
    wear += c.wear * qty
    labor += l * qty
    return (c.filament + c.energy + c.wear + l) * failure * qty
  })
  const itemsCost = costs.reduce((s, c) => s + c, 0)
  const totalCost = itemsCost + i.packagingCents + i.shippingCents
  const suggested = (totalCost * (1 + i.marginPct / 100) + i.channel.fixedFeeCents) / (1 - i.channel.commissionPct / 100)

  const suggestedSubtotals = splitCents(
    Math.round(suggested),
    i.items.map((_, idx) => (itemsCost > 0 ? costs[idx] / itemsCost : 1 / i.items.length)),
  )
  const items = i.items.map((it, idx) => {
    const qty = Math.max(1, it.quantity)
    const suggestedUnitCents = Math.round(suggestedSubtotals[idx] / qty)
    // Sem preço editado o subtotal é a fatia exata do sugerido (a soma bate com o "Sugerido").
    // Preço editado pode ter fração de centavo (total digitado ÷ quantidade): o subtotal volta ao total digitado.
    const manual = it.unitPriceCents
    const unitPriceCents = manual ?? suggestedUnitCents
    const subtotalCents = manual == null ? suggestedSubtotals[idx] : Math.round(manual * qty)
    return { itemId: it.id, costCents: Math.round(costs[idx]), suggestedUnitCents, unitPriceCents, subtotalCents }
  })

  const finalPrice = items.reduce((s, x) => s + x.subtotalCents, 0)
  const commission = (finalPrice * i.channel.commissionPct) / 100 + i.channel.fixedFeeCents
  const profit = finalPrice - totalCost - commission
  return {
    filamentCents: Math.round(filament),
    energyCents: Math.round(energy),
    wearCents: Math.round(wear),
    laborCents: Math.round(labor),
    unitCostCents: Math.round(itemsCost),
    totalCostCents: Math.round(totalCost),
    suggestedPriceCents: Math.round(suggested),
    finalPriceCents: finalPrice,
    commissionCents: Math.round(commission),
    profitCents: Math.round(profit),
    effectiveMarginPct: totalCost > 0 ? (profit / totalCost) * 100 : 0,
    items,
  }
}
