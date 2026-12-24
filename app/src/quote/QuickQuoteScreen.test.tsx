import type { Session } from '@supabase/supabase-js'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import { SessionContext } from '../app/session'
import { calculateQuoteItems } from '../calc/calculateQuoteItems'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { QuoteStatus } from '../domain/types'
import { projectFromQuote } from '../project/record'
import { buildItemsCalcInput, emptyForm, emptyItem, type QuoteContext } from './form'
import { QuickQuoteScreen } from './QuickQuoteScreen'
import { buildQuoteRecord } from './record'
import { TEST_PRINTERS, seedTestData } from '../test/fixtures'

vi.mock('../agents/useAgents', () => ({ useAgents: () => ({ agents: [], loading: false, error: null, online: true, refresh: async () => {} }) }))

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const session = { user: { id: 'u1' } } as Session

async function seedQuote(status: QuoteStatus) {
  const form = { ...emptyForm(ctx), customer: 'Ana', description: 'Vaso', items: [{ ...emptyItem(ctx), hoursText: '1h', materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 20 }] }] }
  const q = buildQuoteRecord(form, ctx, calculateQuoteItems(buildItemsCalcInput(form, ctx)!))
  return repo.quotes.save({ ...q, status })
}

function ProjectPage() {
  return <p>Projeto {useParams().id}</p>
}

function renderScreen(id: string) {
  render(
    <SessionContext.Provider value={session}>
      <MemoryRouter initialEntries={[`/orcamento/${id}`]}>
        <Routes>
          <Route path="/orcamento/:id" element={<QuickQuoteScreen />} />
          <Route path="/projeto/:id" element={<ProjectPage />} />
        </Routes>
      </MemoryRouter>
    </SessionContext.Provider>,
  )
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedTestData(db)
})

test('aprovado sem projeto: "Criar projeto" cria o projeto ligado e navega', async () => {
  const q = await seedQuote('approved')
  renderScreen(q.id)
  await userEvent.click(await screen.findByRole('button', { name: 'Criar projeto' }))
  const projects = await waitFor(async () => {
    const list = await repo.projects.list()
    expect(list).toHaveLength(1)
    return list
  })
  expect(projects[0].quoteId).toBe(q.id)
  expect(await screen.findByText(`Projeto ${projects[0].id}`)).toBeInTheDocument()
})

test('aprovado com projeto: "Abrir projeto" navega sem criar outro', async () => {
  const q = await seedQuote('approved')
  const p = await repo.projects.save(projectFromQuote(q))
  renderScreen(q.id)
  expect(screen.queryByRole('button', { name: 'Criar projeto' })).toBeNull()
  await userEvent.click(await screen.findByRole('button', { name: 'Abrir projeto' }))
  expect(await screen.findByText(`Projeto ${p.id}`)).toBeInTheDocument()
  expect(await repo.projects.list()).toHaveLength(1)
})

test('rascunho não mostra nenhum dos dois botões', async () => {
  const q = await seedQuote('draft')
  renderScreen(q.id)
  await screen.findByRole('button', { name: 'Salvar' })
  expect(screen.queryByRole('button', { name: 'Criar projeto' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Abrir projeto' })).toBeNull()
})
