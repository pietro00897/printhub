import type { PartBreakdown, ProjectBreakdown } from '../domain/types'
import { CalcError } from './calculateQuote'
import { machineCost, type MachineInput } from './machineCost'

export interface ProjectCalcInput {
  parts: { id: string; copies: number; machine: MachineInput; wasteCents?: number }[] // copies = quantity + reprints; wasteCents = perda das canceladas (sem taxa de falha, já é perda real)
  laborHours: number
  laborCentsPerHour: number
  packagingCents: number
  shippingCents: number
  channel: { commissionPct: number; fixedFeeCents: number }
  failureRatePct: number
  marginPct: number
  finalPriceCents?: number | null
}

export function calculateProject(i: ProjectCalcInput): ProjectBreakdown {
  if (i.channel.commissionPct >= 100) throw new CalcError('A comissão do canal precisa ser menor que 100%.')

  const failure = 1 + i.failureRatePct / 100
  let partsCost = 0
  const parts: PartBreakdown[] = i.parts.map((p) => {
    const c = machineCost(p.machine)
    const cost = (c.filament + c.energy + c.wear) * failure * p.copies + (p.wasteCents ?? 0)
    partsCost += cost
    return {
      partId: p.id,
      filamentCents: Math.round(c.filament),
      energyCents: Math.round(c.energy),
      wearCents: Math.round(c.wear),
      costCents: Math.round(cost),
    }
  })

  const labor = i.laborHours * i.laborCentsPerHour * failure
  const totalCost = partsCost + labor + i.packagingCents + i.shippingCents
  const suggested = (totalCost * (1 + i.marginPct / 100) + i.channel.fixedFeeCents) / (1 - i.channel.commissionPct / 100)

  const finalPrice = i.finalPriceCents ?? Math.round(suggested)
  const commission = (finalPrice * i.channel.commissionPct) / 100 + i.channel.fixedFeeCents
  const profit = finalPrice - totalCost - commission

  return {
    parts,
    laborCents: Math.round(labor),
    totalCostCents: Math.round(totalCost),
    suggestedPriceCents: Math.round(suggested),
    finalPriceCents: finalPrice,
    commissionCents: Math.round(commission),
    profitCents: Math.round(profit),
    effectiveMarginPct: totalCost > 0 ? (profit / totalCost) * 100 : 0,
  }
}
