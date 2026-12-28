import type { Session } from '@supabase/supabase-js'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import { SessionContext } from '../app/session'
import { calculateQuoteItems } from '../calc/calculateQuoteItems'
import { resetClientOffers } from '../clients/clientOffer'
import { ensureClient } from '../clients/clients'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { QuoteStatus } from '../domain/types'
import { openExternal } from '../platform/openExternal'
import { clearSentQuestion } from '../share/sentQuestion'
import { buildItemsCalcInput, emptyForm, emptyItem, type QuoteContext } from './form'
import { QuickQuoteScreen } from './QuickQuoteScreen'
import { buildQuoteRecord } from './record'
import { TEST_PRINTERS, seedTestData } from '../test/fixtures'

vi.mock('../agents/useAgents', () => ({ useAgents: () => ({ agents: [], loading: false, error: null, online: true, refresh: async () => {} }) }))
vi.mock('../platform/openExternal', () => ({ openExternal: vi.fn().mockResolvedValue(undefined) }))
vi.mock('../share/upload', () => ({ uploadQuotePdf: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')) }))

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const session = { user: { id: 'u1' } } as Session

async function seedQuote(status: QuoteStatus, customer = 'Ana') {
  const form = { ...emptyForm(ctx), customer, description: 'Vaso', items: [{ ...emptyItem(ctx), hoursText: '1h', materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 20 }] }] }
  const q = buildQuoteRecord(form, ctx, calculateQuoteItems(buildItemsCalcInput(form, ctx)!))
  return repo.quotes.save({ ...q, status })
}

function renderScreen(id: string) {
  const Project = () => <p>Projeto {useParams().id}</p>
  render(
    <SessionContext.Provider value={session}>
      <MemoryRouter initialEntries={[`/orcamento/${id}`]}>
        <Routes>
          <Route path="/orcamento/:id" element={<QuickQuoteScreen />} />
          <Route path="/projeto/:id" element={<Project />} />
        </Routes>
      </MemoryRouter>
    </SessionContext.Provider>,
  )
}

beforeEach(async () => {
  vi.clearAllMocks()
  clearSentQuestion()
  resetClientOffers()
  await db.delete()
  await db.open()
  await seedTestData(db)
})

test('Enviar WhatsApp abre a conversa do cliente, pergunta se enviou e só congela com "Sim, enviei"', async () => {
  await ensureClient('Ana', '(32) 99999-1234')
  const q = await seedQuote('draft')
  renderScreen(q.id)
  await userEvent.click(await screen.findByRole('button', { name: 'Enviar WhatsApp' }))
  await waitFor(() => expect(openExternal).toHaveBeenCalledOnce())
  expect(vi.mocked(openExternal).mock.calls[0][0]).toMatch(/^https:\/\/wa\.me\/5532999991234\?text=/)
  expect(await screen.findByText('Você enviou o orçamento?', undefined, { timeout: 2000 })).toBeInTheDocument()
  expect((await repo.quotes.get(q.id))?.status).toBe('draft')
  await userEvent.click(screen.getByRole('button', { name: 'Sim, enviei' }))
  await waitFor(async () => expect((await repo.quotes.get(q.id))?.status).toBe('sent'))
  expect(await screen.findByRole('button', { name: 'Duplicar' })).toBeInTheDocument()
})

test('"Não enviei" mantém o rascunho editável', async () => {
  const q = await seedQuote('draft')
  renderScreen(q.id)
  await userEvent.click(await screen.findByRole('button', { name: 'Enviar WhatsApp' }))
  await waitFor(() => expect(openExternal).toHaveBeenCalledOnce())
  await userEvent.click(await screen.findByRole('button', { name: 'Não enviei' }, { timeout: 2000 }))
  expect(screen.queryByText('Você enviou o orçamento?')).toBeNull()
  expect((await repo.quotes.get(q.id))?.status).toBe('draft')
  expect(screen.getByRole('button', { name: 'Salvar' })).toBeInTheDocument()
})

test('enviado: "Cliente aprovou" na tela do orçamento e depois oferece "Criar projeto"', async () => {
  const q = await seedQuote('sent')
  renderScreen(q.id)
  await userEvent.click(await screen.findByRole('button', { name: 'Cliente aprovou' }))
  await waitFor(async () => expect((await repo.quotes.get(q.id))?.status).toBe('approved'))
  expect(await screen.findByText('Próximo passo: criar o projeto.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Criar projeto' }))
  await waitFor(async () => expect(await repo.projects.list()).toHaveLength(1))
})

test('enviado: "Cliente recusou" marca como recusado', async () => {
  const q = await seedQuote('sent')
  renderScreen(q.id)
  await userEvent.click(await screen.findByRole('button', { name: 'Cliente recusou' }))
  await waitFor(async () => expect((await repo.quotes.get(q.id))?.status).toBe('rejected'))
  expect(await screen.findByText('Cliente recusou.')).toBeInTheDocument()
})

test('salvar com nome que não está em Clientes oferece "Criar cliente" e liga o orçamento', async () => {
  const q = await seedQuote('draft', 'Bruno')
  renderScreen(q.id)
  await userEvent.click(await screen.findByRole('button', { name: 'Salvar' }))
  await userEvent.type(await screen.findByLabelText('WhatsApp (opcional)'), '32 98888-7777')
  await userEvent.click(screen.getByRole('button', { name: 'Criar cliente' }))
  await waitFor(async () => expect((await repo.quotes.get(q.id))?.clientId).toBeTruthy())
  const clients = await repo.clients.list()
  expect(clients).toMatchObject([{ name: 'Bruno', phone: '32 98888-7777' }])
  expect(screen.queryByRole('button', { name: 'Criar cliente' })).toBeNull()
})
