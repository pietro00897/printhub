import type { PartBreakdown, ProjectBreakdown } from '../domain/types'
import { assertChannel, channelFeeCents, feePerOf, priceForNet, type ChannelFees } from './channelFees'
import { machineCost, type MachineInput } from './machineCost'

export interface ProjectCalcInput {
  parts: { id: string; copies: number; quantity?: number; machine: MachineInput; wasteCents?: number }[] // copies = quantity + reprints; quantity = peças pedidas (ausente = copies); wasteCents = perda das canceladas (sem taxa de falha, já é perda real)
  laborHours: number
  laborCentsPerHour: number
  packagingCents: number
  shippingCents: number
  channel: ChannelFees
  failureRatePct: number
  marginPct: number
  finalPriceCents?: number | null
}

export function calculateProject(i: ProjectCalcInput): ProjectBreakdown {
  assertChannel(i.channel)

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
  // Frete repassado sem margem, como no orçamento (antes: frete de R$ 20 com 60% de margem virava ~R$ 32).
  const net = (totalCost - i.shippingCents) * (1 + i.marginPct / 100) + i.shippingCents
  // Taxa por unidade: as unidades do projeto são as peças pedidas (sem as reimpressões), todas pelo preço médio.
  const units = Math.max(1, i.parts.reduce((s, p) => s + (p.quantity ?? p.copies), 0))
  const suggested = feePerOf(i.channel) === 'unit' ? Math.ceil(priceForNet(i.channel, net / units) - 1e-6) * units : priceForNet(i.channel, net)

  const finalPrice = i.finalPriceCents ?? Math.round(suggested)
  const commission = channelFeeCents(i.channel, [{ unitCents: finalPrice / units, quantity: units }], finalPrice)
  const profit = finalPrice - totalCost - commission
  const marginBase = totalCost - i.shippingCents

  return {
    parts,
    laborCents: Math.round(labor),
    totalCostCents: Math.round(totalCost),
    suggestedPriceCents: Math.round(suggested),
    finalPriceCents: finalPrice,
    commissionCents: Math.round(commission),
    profitCents: Math.round(profit),
    effectiveMarginPct: marginBase > 0 ? (profit / marginBase) * 100 : 0,
  }
}
