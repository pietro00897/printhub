import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { MarketSourceResult } from '../domain/types'
import { openExternal } from '../platform/openExternal'
import { MarketPanel } from './MarketPanel'

vi.mock('../platform/openExternal', () => ({ openExternal: vi.fn().mockResolvedValue(undefined) }))

const results: MarketSourceResult[] = [
  { source: 'mercadolivre', status: 'ok', summary: { minCents: 3000, medianCents: 5000, maxCents: 8000, count: 12 }, listings: [{ title: 'Vaso X', priceCents: 4990, url: 'https://ml/x' }], fallbackUrl: 'https://ml' },
  { source: 'shopee', status: 'blocked', summary: null, listings: [], fallbackUrl: 'https://shopee.com.br/search?keyword=vaso' },
]

test('compara usando a descrição quando o campo está vazio', async () => {
  const search = vi.fn().mockResolvedValue(results)
  const onResults = vi.fn()
  render(<MarketPanel defaultKeywords="vaso" priceCents={7000} online search={search} onResults={onResults} />)
  await userEvent.click(screen.getByRole('button', { name: 'Comparar' }))
  expect(search).toHaveBeenCalledWith('vaso')
  expect(onResults).toHaveBeenCalledWith('vaso', results)
  expect(await screen.findByTestId('market-position')).toHaveTextContent('acima do mercado')
  expect(screen.getByText(/12 anúncios/)).toBeInTheDocument()
})

test('Shopee bloqueada mostra o botão Ver na Shopee', async () => {
  render(<MarketPanel defaultKeywords="vaso" priceCents={5000} online search={vi.fn().mockResolvedValue(results)} />)
  await userEvent.click(screen.getByRole('button', { name: 'Comparar' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Ver na Shopee' }))
  expect(openExternal).toHaveBeenCalledWith('https://shopee.com.br/search?keyword=vaso')
})

test('offline desabilita a comparação', () => {
  render(<MarketPanel defaultKeywords="vaso" priceCents={5000} online={false} search={vi.fn()} />)
  expect(screen.getByRole('button', { name: 'Comparar' })).toBeDisabled()
  expect(screen.getByText('Comparação precisa de internet.')).toBeInTheDocument()
})
