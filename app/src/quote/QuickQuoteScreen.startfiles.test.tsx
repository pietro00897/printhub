import type { Session } from '@supabase/supabase-js'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import { SessionContext } from '../app/session'
import { calculateQuoteItems } from '../calc/calculateQuoteItems'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import { buildItemsCalcInput, emptyForm, emptyItem, type QuoteContext } from './form'
import { clearPendingFiles, setPendingFiles } from './pendingFiles'
import { QuickQuoteScreen } from './QuickQuoteScreen'
import { buildQuoteRecord } from './record'
import { gcodeFile } from './testFixtures'
import { TEST_PRINTERS, seedTestData } from '../test/fixtures'

vi.mock('../agents/useAgents', () => ({ useAgents: () => ({ agents: [], loading: false, error: null, online: true, refresh: async () => {} }) }))

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const session = { user: { id: 'u1' } } as Session

async function seedQuoteId() {
  const form = { ...emptyForm(ctx), customer: 'Ana', description: 'Vaso', items: [{ ...emptyItem(ctx), hoursText: '1h', materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 20 }] }] }
  return (await repo.quotes.save(buildQuoteRecord(form, ctx, calculateQuoteItems(buildItemsCalcInput(form, ctx)!)))).id
}

// Como no App: "/" e "/orcamento/:id" renderizam <QuickQuoteScreen/> na mesma posição, então o estado da tela sobrevive.
function renderApp(quoteId: string) {
  render(
    <SessionContext.Provider value={session}>
      <MemoryRouter initialEntries={['/']}>
        <nav>
          <Link to={`/orcamento/${quoteId}`}>ir ao salvo</Link>
          <Link to="/">ir ao novo</Link>
        </nav>
        <Routes>
          <Route path="/" element={<QuickQuoteScreen />} />
          <Route path="/orcamento/:id" element={<QuickQuoteScreen />} />
        </Routes>
      </MemoryRouter>
    </SessionContext.Provider>,
  )
}

beforeEach(async () => {
  clearPendingFiles()
  await db.delete()
  await db.open()
  await seedTestData(db)
})

test('1 arquivo vindo de /fatiados preenche o orçamento novo uma vez só', async () => {
  const id = await seedQuoteId()
  setPendingFiles([gcodeFile('a.gcode')])
  renderApp(id)
  expect(await screen.findByDisplayValue('2h00')).toBeInTheDocument()
  await userEvent.click(screen.getByText('ir ao salvo'))
  await screen.findByText('Vaso', { selector: 'h1, h1 *' }).catch(() => null)
  await userEvent.click(screen.getByText('ir ao novo'))
  await screen.findByRole('heading', { level: 1, name: 'Novo orçamento' })
  // O formulário preenchido voltou do rascunho (UX1), mas a importação não rodou de novo: um item só.
  expect(screen.getAllByDisplayValue('2h00')).toHaveLength(1)
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('vários arquivos não reabrem a importação ao voltar ao orçamento novo', async () => {
  const id = await seedQuoteId()
  setPendingFiles([gcodeFile('a.gcode'), gcodeFile('b.gcode')])
  renderApp(id)
  await screen.findByRole('dialog', { name: 'Importar arquivos' })
  await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  await userEvent.click(screen.getByText('ir ao salvo'))
  await userEvent.click(screen.getByText('ir ao novo'))
  await screen.findByRole('heading', { level: 1, name: 'Novo orçamento' })
  expect(screen.queryByRole('dialog')).toBeNull()
})
