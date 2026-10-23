import { render, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { CalcBreakdown } from '../domain/types'
import { PricePlate } from './PricePlate'

const b: CalcBreakdown = {
  filamentCents: 850, energyCents: 58, wearCents: 390, laborCents: 0, unitCostCents: 1428, totalCostCents: 1628,
  suggestedPriceCents: 3814, finalPriceCents: 3814, commissionCents: 1209, profitCents: 977, effectiveMarginPct: 60,
}
const props = { breakdown: b, frozen: false, overridden: true, quantity: 1, extrasCents: 200, onFinalPrice: vi.fn(), onResetFinal: vi.fn() }

test('com 2 itens mostra a lista Itens e esconde o preço final editável', () => {
  render(<PricePlate {...props} items={[
    { name: 'Suporte', quantity: 2, subtotalCents: 2500 },
    { name: 'Gancho', quantity: 1, subtotalCents: 1314 },
  ]} />)
  const list = screen.getByRole('list', { name: 'Itens' })
  const rows = within(list).getAllByRole('listitem')
  expect(rows).toHaveLength(2)
  expect(rows[0]).toHaveTextContent('2×')
  expect(rows[0]).toHaveTextContent('Suporte')
  expect(rows[0]).toHaveTextContent('25,00')
  expect(screen.queryByLabelText('Preço final')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Voltar ao preço sugerido' })).toBeNull()
})

test('com 1 item não mostra a lista e mantém o campo Preço final', () => {
  render(<PricePlate {...props} items={[{ name: 'Suporte', quantity: 1, subtotalCents: 3814 }]} />)
  expect(screen.queryByRole('list', { name: 'Itens' })).toBeNull()
  expect(screen.getByLabelText('Preço final')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Voltar ao preço sugerido' })).toBeInTheDocument()
})
