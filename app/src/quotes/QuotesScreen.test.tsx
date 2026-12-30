import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom'
import { beforeEach, expect, test } from 'vitest'
import { calculateQuoteItems } from '../calc/calculateQuoteItems'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import { buildItemsCalcInput, emptyForm, emptyItem, type QuoteContext } from '../quote/form'
import { buildQuoteRecord } from '../quote/record'
import { QuotesScreen } from './QuotesScreen'
import { TEST_PRINTERS } from '../test/fixtures'

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }

function quote(customer: string, description: string, createdAt: string) {
  const form = { ...emptyForm(ctx), customer, description, items: [{ ...emptyItem(ctx), hoursText: '1h', materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 20 }] }] }
  return buildQuoteRecord(form, ctx, calculateQuoteItems(buildItemsCalcInput(form, ctx)!), undefined, createdAt)
}

function QuotePage() {
  return <p>Abriu {useParams().id}</p>
}

function renderScreen() {
  render(
    <MemoryRouter initialEntries={['/orcamentos']}>
      <Routes>
        <Route path="/orcamentos" element={<QuotesScreen />} />
        <Route path="/orcamento/:id" element={<QuotePage />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(async () => {
  await db.delete()
  await db.open()
})

test('sem orçamentos mostra o aviso de lista vazia', async () => {
  renderScreen()
  expect(await screen.findByText('Nenhum orçamento ainda. Faça o primeiro na aba Orçamento.')).toBeInTheDocument()
})

test('lista do mais novo para o mais antigo e filtra pela busca', async () => {
  await repo.quotes.save(quote('Ana', 'Vaso', '2026-10-01T10:00:00.000Z'))
  await repo.quotes.save(quote('Bruno', 'Suporte', '2026-10-03T10:00:00.000Z'))
  renderScreen()
  const links = await screen.findAllByRole('link')
  expect(links.map((l) => l.textContent)).toEqual([expect.stringContaining('Suporte'), expect.stringContaining('Vaso')])
  await userEvent.type(screen.getByLabelText('Buscar'), 'ana')
  await waitFor(() => expect(screen.queryByText('Suporte')).toBeNull())
  expect(screen.getByText('Vaso')).toBeInTheDocument()
})

test('trocar o status grava no banco', async () => {
  const q = await repo.quotes.save(quote('Ana', 'Vaso', '2026-10-01T10:00:00.000Z'))
  renderScreen()
  await userEvent.selectOptions(await screen.findByLabelText('Status de Vaso'), 'Aprovado')
  await waitFor(async () => expect((await repo.quotes.get(q.id))?.status).toBe('approved'))
})

test('duplicar cria um rascunho novo e abre ele', async () => {
  const q = await repo.quotes.save({ ...quote('Ana', 'Vaso', '2026-10-01T10:00:00.000Z'), status: 'sent' })
  renderScreen()
  await userEvent.click(await screen.findByRole('button', { name: 'Duplicar' }))
  const opened = await screen.findByText(/^Abriu /)
  const copyId = opened.textContent!.replace('Abriu ', '')
  expect(copyId).not.toBe(q.id)
  expect((await repo.quotes.get(copyId))?.status).toBe('draft')
})

test('orçamento sem descrição e com 2 itens mostra o título pelos itens', async () => {
  const form = { ...emptyForm(ctx), description: '', items: [1, 2].map((n) => ({ ...emptyItem(ctx), name: n === 1 ? 'Pé' : 'Tampa', hoursText: '1h', materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 20 }] })) }
  await repo.quotes.save(buildQuoteRecord(form, ctx, calculateQuoteItems(buildItemsCalcInput(form, ctx)!), undefined, '2026-10-01T10:00:00.000Z'))
  renderScreen()
  expect(await screen.findByText('Pé e mais 1 item')).toBeInTheDocument()
})

test('#88: Excluir pede confirmação, some da lista e Desfazer traz de volta', async () => {
  const q = await repo.quotes.save(quote('Ana', 'Vaso', '2026-10-01T10:00:00.000Z'))
  renderScreen()
  await userEvent.click(await screen.findByRole('button', { name: 'Excluir Vaso' }))
  const confirm = screen.getByRole('alertdialog', { name: 'Excluir Vaso' })
  expect(confirm).toHaveTextContent('Excluir o orçamento Vaso?')
  expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus()
  await userEvent.click(screen.getByRole('button', { name: 'Excluir orçamento' }))
  expect(await screen.findByText('Orçamento Vaso excluído.')).toBeInTheDocument()
  await waitFor(() => expect(screen.queryByRole('link', { name: /Vaso/ })).toBeNull())
  expect(await repo.quotes.get(q.id)).toBeUndefined()
  await userEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
  expect(await screen.findByRole('link', { name: /Vaso/ })).toBeInTheDocument()
  expect((await repo.quotes.get(q.id))?.description).toBe('Vaso')
})

test('#88: Cancelar não exclui e avisa quando há projeto ligado', async () => {
  const q = await repo.quotes.save(quote('Ana', 'Vaso', '2026-10-01T10:00:00.000Z'))
  await db.projects.put({ id: 'p1', name: 'Projeto da Ana', quoteId: q.id, deleted: false, updatedAt: '2026-10-02T00:00:00.000Z', dirty: 0 } as never)
  renderScreen()
  await userEvent.click(await screen.findByRole('button', { name: 'Excluir Vaso' }))
  expect(await screen.findByText('Projeto da Ana')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(await repo.quotes.get(q.id)).toBeDefined()
})
