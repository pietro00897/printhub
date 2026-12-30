import type { SalesChannel } from '../domain/types'
import { CalcError } from './calculateQuote'
import { calculateQuoteItems, type CalcItemsInput } from './calculateQuoteItems'

export interface ChannelPrice {
  channel: SalesChannel
  /** null: o canal não fecha a conta (comissão de 100% ou mais). */
  priceCents: number | null
  feesCents: number
  profitCents: number
}

/** Preço sugerido do mesmo orçamento em cada canal (sem preço digitado nem desconto). */
export function channelPrices(input: CalcItemsInput, channels: SalesChannel[]): ChannelPrice[] {
  const items = input.items.map((it) => ({ ...it, unitPriceCents: null }))
  return channels.map((channel) => {
    try {
      const b = calculateQuoteItems({ ...input, items, channel, discount: null })
      return { channel, priceCents: b.finalPriceCents, feesCents: b.commissionCents, profitCents: b.profitCents }
    } catch (e) {
      if (e instanceof CalcError) return { channel, priceCents: null, feesCents: 0, profitCents: 0 }
      throw e
    }
  })
}
