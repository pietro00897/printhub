import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import type { SalesChannel } from '../domain/types'
import { ChannelsSection } from './ChannelsSection'

const E = '1970-01-01T00:00:00.000Z'
const old: SalesChannel = { id: 'ml', name: 'Mercado Livre', commissionPct: 14, fixedFeeCents: 675, updatedAt: E, deleted: false }
const shopee: SalesChannel = { id: 'sp', name: 'Shopee', commissionPct: 20, fixedFeeCents: 400, updatedAt: E, deleted: false }

beforeEach(async () => {
  await db.delete()
  await db.open()
})

async function renderWith(channels: SalesChannel[]) {
  for (const c of channels) await repo.channels.save(c)
  const list = await repo.channels.list()
  return render(<ChannelsSection channels={list} />)
}

test('canal antigo aparece como "uma vez por pedido" e salvar sem mexer não cria campos novos', async () => {
  await renderWith([old])
  const form = screen.getByRole('form', { name: 'Canal Mercado Livre' })
  expect(within(form).getByLabelText('Taxa fixa cobrada')).toHaveValue('order')
  expect(within(form).getByText('As taxas mudam: confira no site do marketplace.')).toBeInTheDocument()
  await userEvent.click(within(form).getByRole('button', { name: 'Salvar' }))
  expect(await within(form).findByText('Canal salvo.')).toBeInTheDocument()
  const saved = await repo.channels.get('ml')
  expect(saved?.feePer).toBeUndefined()
  expect(saved?.tiers).toBeUndefined()
})

test('troca para por unidade e adiciona faixas, salvas em ordem de preço', async () => {
  await renderWith([old])
  const form = screen.getByRole('form', { name: 'Canal Mercado Livre' })
  await userEvent.selectOptions(within(form).getByLabelText('Taxa fixa cobrada'), 'unit')
  await userEvent.click(within(form).getByRole('button', { name: 'Adicionar faixa de preço' }))
  await userEvent.click(within(form).getByRole('button', { name: 'Adicionar faixa de preço' }))
  const tiers = within(form).getAllByRole('listitem')
  expect(tiers).toHaveLength(2)
  // a 2ª faixa vira "até R$ 20,00", menor que a 1ª (R$ 50,00): o registro sai ordenado
  const upTo = within(tiers[1]).getByLabelText('Até (R$)')
  await userEvent.clear(upTo)
  await userEvent.type(upTo, '20,00')
  expect(within(form).getByLabelText('Comissão acima das faixas (%)')).toBeInTheDocument()
  await userEvent.click(within(form).getByRole('button', { name: 'Salvar' }))
  await waitFor(async () => expect((await repo.channels.get('ml'))?.tiers?.map((t) => t.upToCents)).toEqual([2000, 5000]))
  expect((await repo.channels.get('ml'))?.feePer).toBe('unit')
})

test('remover faixa', async () => {
  await renderWith([{ ...old, tiers: [{ upToCents: 5000, commissionPct: 10, fixedFeeCents: 0 }] }])
  const form = screen.getByRole('form', { name: 'Canal Mercado Livre' })
  await userEvent.click(within(form).getByRole('button', { name: 'Remover faixa 1' }))
  expect(within(form).queryAllByRole('listitem')).toHaveLength(0)
  expect(within(form).getByText('Sem faixas: a mesma comissão e taxa em qualquer preço.')).toBeInTheDocument()
})

test('Shopee oferece as faixas de 2026 e salva com taxa por unidade', async () => {
  await renderWith([shopee])
  const form = screen.getByRole('form', { name: 'Canal Shopee' })
  await userEvent.click(within(form).getByRole('button', { name: 'Usar faixas da Shopee (2026)' }))
  expect(within(form).getAllByRole('listitem')).toHaveLength(3)
  await userEvent.click(within(form).getByRole('button', { name: 'Salvar' }))
  await waitFor(async () => expect((await repo.channels.get('sp'))?.tiers).toHaveLength(3))
  const saved = (await repo.channels.get('sp'))!
  expect(saved).toMatchObject({ commissionPct: 14, fixedFeeCents: 2600, feePer: 'unit' })
  expect(saved.tiers![0]).toEqual({ upToCents: 7999, commissionPct: 20, fixedFeeCents: 450 })
})

test('canal novo já vem com taxa por unidade', async () => {
  await renderWith([])
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar canal' }))
  await waitFor(async () => expect(await repo.channels.list()).toHaveLength(1))
  expect((await repo.channels.list())[0].feePer).toBe('unit')
})
