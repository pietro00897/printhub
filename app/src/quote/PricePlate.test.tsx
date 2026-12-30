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

test('sem nada de produção mostra "Preencha tempo e gramas" no lugar do valor', () => {
  render(<PricePlate {...props} breakdown={{ ...b, finalPriceCents: 320, suggestedPriceCents: 320 }} items={[{ name: '', quantity: 1, subtotalCents: 320 }]} pending />)
  expect(screen.getByTestId('price-pending')).toHaveTextContent('Preencha tempo e gramas')
  expect(screen.getByText('Preço: preencha tempo e gramas')).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Resumo do preço' })).toHaveTextContent('Preencha tempo e gramas')
  // o valor de embalagem + margem não aparece como se fosse o preço
  expect(screen.queryByText(/Lucro de/)?.closest('[hidden]')).not.toBeNull()
  // o campo Preço final também não mostra os R$ 3,20
  expect(screen.getByLabelText('Preço final')).toHaveValue('')
})

test('com quantidade 3 mostra quanto sai cada unidade', () => {
  render(<PricePlate {...props} breakdown={{ ...b, finalPriceCents: 10000 }} items={[{ name: 'Suporte', quantity: 3, subtotalCents: 10000 }]} />)
  expect(screen.getByTestId('price-each').textContent?.replace(/\s/g, ' ')).toBe('≈ R$ 33,33 cada · 3 unidades')
})

test('com quantidade 1 não mostra preço por unidade', () => {
  render(<PricePlate {...props} items={[{ name: 'Suporte', quantity: 1, subtotalCents: 3814 }]} />)
  expect(screen.queryByTestId('price-each')).toBeNull()
})

test('na lista de itens, quem tem 2 ou mais unidades mostra o preço de cada', () => {
  render(<PricePlate {...props} items={[
    { name: 'Suporte', quantity: 4, subtotalCents: 2500 },
    { name: 'Gancho', quantity: 1, subtotalCents: 1314 },
  ]} />)
  const rows = within(screen.getByRole('list', { name: 'Itens' })).getAllByRole('listitem')
  expect(rows[0]).toHaveTextContent('6,25 cada')
  expect(rows[1]).not.toHaveTextContent('cada')
})

test('sem mão de obra mostra o aviso com atalho; sem o atalho, nada', async () => {
  const onAddLabor = vi.fn()
  const { rerender } = render(<PricePlate {...props} items={[{ name: 'Suporte', quantity: 1, subtotalCents: 3814 }]} onAddLabor={onAddLabor} />)
  expect(screen.getByTestId('no-labor')).toHaveTextContent('Sem mão de obra: o seu tempo (tirar suporte, lixar, embalar) não está no preço.')
  screen.getByRole('button', { name: 'Incluir acabamento' }).click()
  expect(onAddLabor).toHaveBeenCalledOnce()
  rerender(<PricePlate {...props} items={[{ name: 'Suporte', quantity: 1, subtotalCents: 3814 }]} />)
  expect(screen.queryByTestId('no-labor')).toBeNull()
})

const one = [{ name: 'Suporte', quantity: 1, subtotalCents: 3814 }]
const norm = (s: string | null) => (s ?? '').replace(/\s/g, ' ')

test('com desconto mostra o preço sem desconto riscado e o valor do desconto', () => {
  render(<PricePlate {...props} items={one} breakdown={{ ...b, finalPriceCents: 3433, listPriceCents: 3814, discountCents: 381 }} />)
  const line = screen.getByTestId('price-discount')
  expect(line.querySelector('s')).toHaveTextContent('38,14')
  expect(norm(line.textContent)).toContain('desconto de R$ 3,81')
  render(<PricePlate {...props} items={one} />)
  expect(screen.getAllByTestId('price-discount')).toHaveLength(1)
})

test('mostra R$ por grama e o aviso de preço mínimo', () => {
  render(<PricePlate {...props} items={one} totalGrams={100} breakdown={{ ...b, minimumCents: 3000 }} />)
  expect(norm(screen.getByTestId('per-gram').textContent)).toBe('R$ 0,38/g')
  expect(norm(screen.getByTestId('min-order').textContent)).toBe('Subiu pro mínimo de R$ 30,00')
})

test('sem gramas nem mínimo, a linha não aparece', () => {
  render(<PricePlate {...props} items={one} />)
  expect(screen.queryByTestId('per-gram')).toBeNull()
  expect(screen.queryByTestId('min-order')).toBeNull()
})

test('botões de arredondar chamam o modo certo e somem congelado ou sem preço', () => {
  const onRound = vi.fn()
  const { rerender } = render(<PricePlate {...props} items={one} onRound={onRound} />)
  screen.getByRole('button', { name: 'Inteiro' }).click()
  screen.getByRole('button', { name: ',90' }).click()
  expect(onRound.mock.calls).toEqual([['whole'], ['ninety']])
  rerender(<PricePlate {...props} items={one} onRound={onRound} frozen />)
  expect(screen.queryByRole('button', { name: 'Inteiro' })).toBeNull()
  rerender(<PricePlate {...props} items={one} onRound={onRound} pending />)
  expect(screen.queryByRole('button', { name: 'Inteiro' })).toBeNull()
})
