import type { ItemBreakdown, QuoteDiscount, QuoteItemsBreakdown } from '../domain/types'
import { assertChannel, channelFeeCents, feePerOf, priceForNet, type ChannelFees } from './channelFees'
import { machineCost, type MachineInput } from './machineCost'
import { discountCents } from './pricing'

export interface CalcItemsInput {
  items: { id: string; quantity: number; laborHours: number; machine: MachineInput; unitPriceCents: number | null }[]
  packagingCents: number
  /** Frete: repassado sem margem (entra no preço depois da margem; só as taxas do canal sobre ele são cobertas). */
  shippingCents: number
  channel: ChannelFees
  laborCentsPerHour: number
  failureRatePct: number
  marginPct: number
  /** Desconto sobre o preço final (sugerido ou digitado); ausente = sem desconto. */
  discount?: QuoteDiscount | null
  /** Preço mínimo por pedido: o sugerido não fica abaixo dele; ausente ou 0 = desligado. */
  minOrderCents?: number
}

/** Divide `total` (centavos inteiros) pelas frações, sem sobrar nem faltar centavo (maiores restos). */
export function splitCents(total: number, shares: number[]): number[] {
  const exact = shares.map((s) => total * s)
  const parts = exact.map(Math.floor)
  let left = total - parts.reduce((a, b) => a + b, 0)
  const order = exact.map((x, idx) => ({ idx, rest: x - Math.floor(x) })).sort((a, b) => b.rest - a.rest)
  for (let k = 0; left > 0 && order.length; k = (k + 1) % order.length, left--) parts[order[k].idx] += 1
  return parts
}

/*
 * Frete repassado (mudança de 2026-12): antes o frete entrava no custo antes da margem, e um frete
 * de R$ 20 com margem de 60% virava uns R$ 32 no preço. Agora a margem vale só para produção e
 * embalagem; o frete é somado depois dela e só recebe a parte das taxas do canal (com comissão de
 * 0% entra exatos R$ 20). O lucro não muda com o frete e a margem efetiva é sobre o custo sem frete.
 */
export function calculateQuoteItems(i: CalcItemsInput): QuoteItemsBreakdown {
  assertChannel(i.channel)
  const failure = 1 + i.failureRatePct / 100
  const margin = 1 + i.marginPct / 100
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
  const shares = i.items.map((_, idx) => (itemsCost > 0 ? costs[idx] / itemsCost : 1 / i.items.length))
  const qtyOf = (idx: number) => Math.max(1, i.items[idx].quantity)

  // Sugerido de cada item, sem desconto. Taxa por pedido: o pedido todo, dividido pelo custo.
  // Taxa por unidade: cada item tem o próprio unitário (a faixa é a do preço da unidade), em centavos inteiros.
  let suggestedSubtotals: number[]
  let suggested: number
  if (feePerOf(i.channel) === 'unit' && i.items.length) {
    suggestedSubtotals = i.items.map((_, idx) => {
      const net = (costs[idx] + i.packagingCents * shares[idx]) * margin + i.shippingCents * shares[idx]
      return Math.ceil(priceForNet(i.channel, net / qtyOf(idx)) - 1e-6) * qtyOf(idx)
    })
    suggested = suggestedSubtotals.reduce((s, x) => s + x, 0)
  } else {
    suggested = priceForNet(i.channel, (itemsCost + i.packagingCents) * margin + i.shippingCents)
    suggestedSubtotals = splitCents(Math.round(suggested), shares)
  }
  let minimumCents: number | undefined
  const min = i.minOrderCents ?? 0
  if (min > 0 && Math.round(suggested) < min) {
    minimumCents = min
    const total = suggestedSubtotals.reduce((s, x) => s + x, 0)
    suggestedSubtotals = splitCents(min, i.items.map((_, idx) => (total > 0 ? suggestedSubtotals[idx] / total : shares[idx])))
    suggested = min
  }

  // Preço antes do desconto.
  const list = i.items.map((it, idx) => {
    const qty = qtyOf(idx)
    const suggestedUnitCents = Math.round(suggestedSubtotals[idx] / qty)
    // Sem preço editado o subtotal é a fatia exata do sugerido (a soma bate com o "Sugerido").
    // Preço editado pode ter fração de centavo (total digitado ÷ quantidade): o subtotal volta ao total digitado.
    const manual = it.unitPriceCents
    const unitPriceCents = manual ?? suggestedUnitCents
    const subtotalCents = manual == null ? suggestedSubtotals[idx] : Math.round(manual * qty)
    return { itemId: it.id, costCents: Math.round(costs[idx]), suggestedUnitCents, unitPriceCents, subtotalCents }
  })
  const listPrice = list.reduce((s, x) => s + x.subtotalCents, 0)

  // Desconto: dividido entre os itens pelo subtotal, para a soma dos itens continuar sendo o total
  // (o PDF e o WhatsApp mostram os valores já com desconto).
  const discount = discountCents(listPrice, i.discount)
  const netSubtotals = discount > 0 ? splitCents(listPrice - discount, list.map((x) => x.subtotalCents / listPrice)) : null
  const items: ItemBreakdown[] = list.map((x, idx) =>
    netSubtotals
      ? { ...x, unitPriceCents: netSubtotals[idx] / qtyOf(idx), subtotalCents: netSubtotals[idx], listUnitPriceCents: x.unitPriceCents, listSubtotalCents: x.subtotalCents }
      : x,
  )

  const finalPrice = items.reduce((s, x) => s + x.subtotalCents, 0)
  const commission = channelFeeCents(
    i.channel,
    items.map((x, idx) => ({ unitCents: x.subtotalCents / qtyOf(idx), quantity: qtyOf(idx) })),
    finalPrice,
  )
  const profit = finalPrice - totalCost - commission
  const marginBase = totalCost - i.shippingCents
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
    effectiveMarginPct: marginBase > 0 ? (profit / marginBase) * 100 : 0,
    ...(discount > 0 && { listPriceCents: listPrice, discountCents: discount }),
    ...(minimumCents !== undefined && { minimumCents }),
    items,
  }
}
