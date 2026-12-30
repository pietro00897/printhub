import type { ChannelFeePer, ChannelTier } from '../domain/types'
import { CalcError } from './calculateQuote'

/** O que o cálculo precisa de um canal. Sem `feePer` e sem `tiers` = como sempre foi (taxa fixa uma vez por pedido). */
export interface ChannelFees {
  commissionPct: number
  fixedFeeCents: number
  feePer?: ChannelFeePer
  tiers?: ChannelTier[]
}

interface Band {
  /** Preço acima do qual a faixa começa (exclusivo); -Infinity na primeira. */
  fromCents: number
  /** Até este preço (inclusive); Infinity na última. */
  upToCents: number
  commissionPct: number
  fixedFeeCents: number
}

export const feePerOf = (c: ChannelFees): ChannelFeePer => c.feePer ?? 'order'

/** Faixas em ordem, cada uma com início e fim; a comissão e a taxa do canal valem acima da última faixa. */
export function bandsOf(c: ChannelFees): Band[] {
  const tiers = (c.tiers ?? [])
    .filter((t) => Number.isFinite(t.upToCents) && t.upToCents > 0)
    .sort((a, b) => a.upToCents - b.upToCents)
    .filter((t, i, all) => i === 0 || t.upToCents !== all[i - 1].upToCents)
  const bands: Band[] = []
  let from = -Infinity
  for (const t of tiers) {
    bands.push({ fromCents: from, upToCents: t.upToCents, commissionPct: t.commissionPct, fixedFeeCents: t.fixedFeeCents })
    from = t.upToCents
  }
  bands.push({ fromCents: from, upToCents: Infinity, commissionPct: c.commissionPct, fixedFeeCents: c.fixedFeeCents })
  return bands
}

export function assertChannel(c: ChannelFees) {
  if (bandsOf(c).some((b) => b.commissionPct >= 100)) throw new CalcError('A comissão do canal precisa ser menor que 100%.')
}

/** Comissão e taxa fixa que valem para um preço (unitário com taxa por unidade, do pedido com taxa por pedido). */
export function bandFor(c: ChannelFees, priceCents: number): Band {
  const bands = bandsOf(c)
  return bands.find((b) => priceCents <= b.upToCents) ?? bands[bands.length - 1]
}

/** Taxas de um pedido: com taxa por unidade, cada unidade paga a faixa do seu preço; por pedido, uma vez sobre o total. */
export function channelFeeCents(c: ChannelFees, lines: { unitCents: number; quantity: number }[], orderCents: number): number {
  if (feePerOf(c) === 'unit') {
    return lines.reduce((sum, l) => {
      const b = bandFor(c, l.unitCents)
      return sum + l.quantity * ((l.unitCents * b.commissionPct) / 100 + b.fixedFeeCents)
    }, 0)
  }
  const b = bandFor(c, orderCents)
  return (orderCents * b.commissionPct) / 100 + b.fixedFeeCents
}

/**
 * Menor preço (sem arredondar) que, depois da comissão e da taxa fixa, deixa `netCents` livres.
 * O preço depende da faixa e a faixa do preço: calcula em cada faixa e fica com o menor preço que
 * cai dentro dela. Se o preço de uma faixa ficar abaixo do começo dela, a faixa começa a valer no
 * primeiro centavo acima do limite anterior (e ali o que sobra já passa de `netCents`).
 * Sem faixas é a conta de sempre: (net + taxa fixa) ÷ (1 − comissão).
 */
export function priceForNet(c: ChannelFees, netCents: number): number {
  let best = Infinity
  for (const b of bandsOf(c)) {
    const raw = (netCents + b.fixedFeeCents) / (1 - b.commissionPct / 100)
    const candidate = Number.isFinite(b.fromCents) ? Math.max(raw, b.fromCents + 1) : raw
    if (candidate <= b.upToCents && candidate < best) best = candidate
  }
  return best
}
