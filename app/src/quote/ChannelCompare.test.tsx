import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { CalcItemsInput } from '../calc/calculateQuoteItems'
import type { SalesChannel } from '../domain/types'
import { channelPrices } from '../calc/channelPrices'
import { ChannelCompare } from './ChannelCompare'

const E = '1970-01-01T00:00:00.000Z'
const ch = (id: string, commissionPct: number, fixedFeeCents = 0): SalesChannel => ({ id, name: id, commissionPct, fixedFeeCents, updatedAt: E, deleted: false })
const printer = { powerW: 100, purchaseCents: 0, lifeHours: 0, maintenanceCentsPerHour: 0 }
const input: CalcItemsInput = {
  items: [{ id: 'a', quantity: 2, laborHours: 0, unitPriceCents: 99999, machine: { materials: [{ grams: 100, pricePerKgCents: 10000 }], printHours: 0, printer, energyCentsPerKwh: 0 } }],
  packagingCents: 0, shippingCents: 0, channel: ch('direta', 0), laborCentsPerHour: 0, failureRatePct: 0, marginPct: 50,
  discount: { kind: 'pct', value: 50 },
}

test('compara pelo sugerido, sem o preço digitado nem o desconto', () => {
  const [direta, ml] = channelPrices(input, [ch('direta', 0), ch('ml', 20)])
  // custo 2 × R$ 10 = R$ 20; margem 50% → R$ 30 na venda direta; com 20% de comissão, R$ 37,50
  expect(direta).toMatchObject({ priceCents: 3000, feesCents: 0, profitCents: 1000 })
  expect(ml).toMatchObject({ priceCents: 3750, feesCents: 750, profitCents: 1000 })
})

test('canal com comissão de 100% não quebra a lista', () => {
  expect(channelPrices(input, [ch('ruim', 100)])[0].priceCents).toBeNull()
})

test('mostra preço por unidade e escolhe o canal no toque', async () => {
  const onPick = vi.fn()
  render(<ChannelCompare input={input} channels={[ch('direta', 0), ch('ml', 20)]} currentId="direta" units={2} onPick={onPick} />)
  const ml = screen.getByRole('button', { name: /^Usar ml/ })
  expect(ml).toHaveTextContent('R$ 18,75/un')
  expect(ml).toHaveAttribute('aria-pressed', 'false')
  await userEvent.click(ml)
  expect(onPick).toHaveBeenCalledWith('ml')
})
