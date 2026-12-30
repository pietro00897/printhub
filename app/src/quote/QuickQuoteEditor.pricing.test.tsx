import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { SalesChannel } from '../domain/types'
import type { QuoteContext } from './form'
import { QuickQuoteEditor } from './QuickQuoteEditor'
import { TEST_PRINTERS } from '../test/fixtures'

const E = '1970-01-01T00:00:00.000Z'
const channels: SalesChannel[] = [
  { id: 'direta', name: 'Venda direta', commissionPct: 0, fixedFeeCents: 0, updatedAt: E, deleted: false },
  { id: 'shopee', name: 'Shopee', commissionPct: 20, fixedFeeCents: 450, feePer: 'unit', updatedAt: E, deleted: false },
]
const ctx: QuoteContext = { printers: TEST_PRINTERS, channels, filaments: SEED_FILAMENTS, settings: { ...SEED_SETTINGS, marginPct: 60, failureRatePct: 10 } }
const norm = (s: string | null) => (s ?? '').replace(/\s/g, ' ')

async function fill(grams = '100', time = '5h') {
  await userEvent.type(screen.getByLabelText('Gramas 1'), grams)
  await userEvent.type(screen.getByLabelText(/^Tempo de impressão/), time)
}

test('Preço por canal mostra cada canal e um toque troca o canal do orçamento', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  expect(screen.queryByRole('heading', { name: 'Preço por canal' })).toBeNull() // vazio: nada a comparar
  await fill()
  const section = screen.getByRole('heading', { name: 'Preço por canal' }).closest('section')!
  const direta = within(section).getByRole('button', { name: /^Usar Venda direta/ })
  const shopee = within(section).getByRole('button', { name: /^Usar Shopee/ })
  expect(direta).toHaveAttribute('aria-pressed', 'true')
  expect(shopee).toHaveAttribute('aria-pressed', 'false')
  expect(shopee).toHaveTextContent('Taxas')
  await userEvent.click(shopee)
  expect(screen.getByLabelText('Canal')).toHaveValue('shopee')
  expect(within(section).getByRole('button', { name: /^Usar Shopee/ })).toHaveAttribute('aria-pressed', 'true')
  // O preço da placa agora é o da Shopee mostrado na lista.
  const shopeePrice = within(section).getByRole('button', { name: /^Usar Shopee/ }).getAttribute('aria-label')!.match(/R\$\s[\d.]+,\d{2}/)![0]
  expect(norm(screen.getByText(/^Preço R\$/).textContent)).toBe(`Preço ${norm(shopeePrice)}`)
})

test('desconto de 10%: preço riscado, preço final com desconto e o campo digitado continua sendo o final', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await fill()
  await userEvent.click(screen.getByText('Ajustes deste orçamento'))
  const before = screen.getByLabelText('Preço final') as HTMLInputElement
  const listText = before.value
  await userEvent.clear(screen.getByLabelText('Desconto (%)'))
  await userEvent.type(screen.getByLabelText('Desconto (%)'), '10')
  expect(screen.getByTestId('price-discount').querySelector('s')).toHaveTextContent(listText)
  // Digitar o preço final com desconto ativo: o final fica exatamente o digitado.
  const field = screen.getByLabelText('Preço final')
  await userEvent.clear(field)
  await userEvent.type(field, '90,00')
  await userEvent.tab()
  expect(screen.getByLabelText('Preço final')).toHaveValue('90,00')
  expect(screen.getByTestId('price-discount').querySelector('s')).toHaveTextContent('100,00')
})

test('desconto em R$ que dá prejuízo avisa', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await fill()
  await userEvent.click(screen.getByText('Ajustes deste orçamento'))
  await userEvent.click(screen.getByRole('button', { name: 'Desconto em reais' }))
  await userEvent.clear(screen.getByLabelText('Desconto (R$)'))
  await userEvent.type(screen.getByLabelText('Desconto (R$)'), '30')
  expect(screen.getByRole('list', { name: 'Avisos' })).toHaveTextContent('Com esse desconto você tem prejuízo.')
})

test('",90" arredonda o preço por unidade para cima', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await fill()
  await userEvent.click(screen.getByRole('button', { name: ',90' }))
  expect((screen.getByLabelText('Preço final') as HTMLInputElement).value).toMatch(/,90$/)
  await userEvent.click(screen.getByRole('button', { name: 'Inteiro' }))
  expect((screen.getByLabelText('Preço final') as HTMLInputElement).value).toMatch(/,00$/)
})

test('com quantidade 3, o arredondamento é no preço de cada unidade', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await fill()
  await userEvent.clear(screen.getByLabelText('Quantidade'))
  await userEvent.type(screen.getByLabelText('Quantidade'), '3')
  await userEvent.click(screen.getByRole('button', { name: 'Inteiro' }))
  expect(norm(screen.getByTestId('price-each').textContent)).toMatch(/^R\$ \d+,00 cada/)
})

test('preço mínimo por pedido sobe o sugerido e avisa', async () => {
  render(<QuickQuoteEditor ctx={{ ...ctx, settings: { ...ctx.settings, minOrderCents: 50000 } }} />)
  await fill('10', '30min')
  expect(norm(screen.getByTestId('min-order').textContent)).toBe('Subiu pro mínimo de R$ 500,00')
  expect(screen.getByLabelText('Preço final')).toHaveValue('500,00')
})

test('R$ por grama e ajudas de Falhas e Margem', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await fill()
  expect(screen.getByTestId('per-gram').textContent).toMatch(/\/g$/)
  await userEvent.click(screen.getByText('Ajustes deste orçamento'))
  expect(screen.getByText('Falhas 10% = de cada 10 peças, 1 dá errado e você imprime de novo.')).toBeInTheDocument()
  expect(screen.getByText('Margem 60% = o lucro é 60% do custo.')).toBeInTheDocument()
})
