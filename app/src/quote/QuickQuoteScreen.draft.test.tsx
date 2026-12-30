import type { Session } from '@supabase/supabase-js'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Link, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import { SessionContext } from '../app/session'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { getDraft, resetDraftsForTest } from '../draft/drafts'
import { QuickQuoteScreen } from './QuickQuoteScreen'
import { seedTestData } from '../test/fixtures'

vi.mock('../agents/useAgents', () => ({ useAgents: () => ({ agents: [], loading: false, error: null, online: true, refresh: async () => {} }) }))

const session = { user: { id: 'u1' } } as Session

function renderApp() {
  return render(
    <SessionContext.Provider value={session}>
      <MemoryRouter initialEntries={['/']}>
        <nav>
          <Link to="/">Orçamento</Link>
          <Link to="/config">Config</Link>
        </nav>
        <Routes>
          <Route index element={<QuickQuoteScreen />} />
          <Route path="/orcamento/:id" element={<QuickQuoteScreen />} />
          <Route path="/config" element={<p>Tela de config</p>} />
        </Routes>
      </MemoryRouter>
    </SessionContext.Provider>,
  )
}

beforeEach(async () => {
  resetDraftsForTest()
  await db.delete()
  await db.open()
  await seedTestData(db)
})

test('orçamento novo: trocar de aba e voltar mantém cliente e descrição', async () => {
  renderApp()
  await userEvent.type(await screen.findByLabelText('Cliente'), 'Maria')
  await userEvent.type(screen.getByLabelText('Descrição'), 'Vaso grande')
  await userEvent.click(screen.getByRole('link', { name: 'Config' }))
  expect(await screen.findByText('Tela de config')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('link', { name: 'Orçamento' }))
  expect(await screen.findByLabelText('Cliente')).toHaveValue('Maria')
  expect(screen.getByLabelText('Descrição')).toHaveValue('Vaso grande')
})

test('salvar limpa o rascunho do orçamento novo', async () => {
  renderApp()
  await userEvent.type(await screen.findByLabelText('Cliente'), 'Maria')
  await userEvent.type(screen.getByLabelText('Descrição'), 'Vaso')
  await userEvent.type(screen.getByLabelText(/^Tempo de impressão/), '1h')
  await userEvent.type(screen.getByLabelText('Gramas 1'), '20')
  expect(getDraft('quote:new')).not.toBeNull()
  await userEvent.click(await screen.findByRole('button', { name: 'Salvar' }))
  await waitFor(async () => expect(await repo.quotes.list()).toHaveLength(1))
  expect(getDraft('quote:new')).toBeNull()
  await userEvent.click(screen.getByRole('link', { name: 'Config' }))
  await userEvent.click(screen.getByRole('link', { name: 'Orçamento' }))
  expect(await screen.findByLabelText('Cliente')).toHaveValue('')
})

test('descartar o rascunho recuperado esvazia o formulário', async () => {
  const first = renderApp()
  await userEvent.type(await screen.findByLabelText('Cliente'), 'Maria')
  const { flushDraft } = await import('../draft/drafts')
  flushDraft('quote:new')
  first.unmount()
  resetDraftsForTest({ keepStorage: true })
  renderApp()
  expect(await screen.findByText('Rascunho recuperado')).toBeInTheDocument()
  expect(screen.getByLabelText('Cliente')).toHaveValue('Maria')
  await userEvent.click(screen.getByRole('button', { name: 'Descartar' }))
  expect(screen.getByLabelText('Cliente')).toHaveValue('')
  expect(getDraft('quote:new')).toBeNull()
})

test('orçamento em branco não salva nem envia; depois de preencher, salva e o próximo novo lembra impressora e canal', async () => {
  localStorage.removeItem('printhub:lastQuoteDefaults')
  renderApp()
  const save = await screen.findByRole('button', { name: 'Salvar' })
  expect(save).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Enviar WhatsApp' })).toBeDisabled()
  expect(save).toHaveAccessibleDescription(/Preencha o tempo de impressão e os gramas/)
  // sem histórico, o canal padrão é o de venda direta
  expect(screen.getByLabelText('Canal')).toHaveValue('seed-channel-direct')
  await userEvent.selectOptions(screen.getByLabelText('Canal'), 'seed-channel-shopee')
  await userEvent.type(screen.getByLabelText(/^Tempo de impressão/), '1h')
  await userEvent.type(screen.getByLabelText('Gramas 1'), '20')
  expect(save).toBeEnabled()
  await userEvent.click(save)
  await waitFor(async () => expect(await repo.quotes.list()).toHaveLength(1))
  expect(JSON.parse(localStorage.getItem('printhub:lastQuoteDefaults')!)).toMatchObject({ channelId: 'seed-channel-shopee' })
  localStorage.removeItem('printhub:lastQuoteDefaults')
})

test('a impressora escolhida fica, mesmo fechando o app; "Começar outro" limpa o resto e mantém ela', async () => {
  localStorage.removeItem('printhub:lastQuoteDefaults')
  const printers = await repo.printers.list()
  expect(printers.length).toBeGreaterThan(1)
  const other = printers[1]
  const first = renderApp()
  await userEvent.selectOptions(await screen.findByLabelText('Impressora'), other.id)
  await userEvent.type(screen.getByLabelText('Cliente'), 'Maria')
  await userEvent.type(screen.getByLabelText('Descrição'), 'Vaso')
  first.unmount()

  // reabrir o app: o rascunho volta e a impressora também
  resetDraftsForTest({ keepStorage: true })
  renderApp()
  expect(await screen.findByLabelText('Cliente')).toHaveValue('Maria')
  expect(screen.getByText('Rascunho recuperado')).toBeInTheDocument()
  expect(screen.getByLabelText('Impressora')).toHaveValue(other.id)

  await userEvent.click(screen.getByRole('button', { name: 'Começar outro' }))
  expect(screen.getByLabelText('Cliente')).toHaveValue('')
  expect(screen.getByLabelText('Descrição')).toHaveValue('')
  expect(screen.getByLabelText('Impressora')).toHaveValue(other.id)
  expect(screen.queryByText('Rascunho recuperado')).toBeNull()
  expect(getDraft('quote:new')).toBeNull()
  await waitFor(() => expect(localStorage.getItem('printhub:draft:quote:new')).toBeNull())
})
