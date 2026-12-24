import type { Session } from '@supabase/supabase-js'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import { SessionContext } from '../app/session'
import { calculateQuoteItems } from '../calc/calculateQuoteItems'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { Agent, MarketSourceResult } from '../domain/types'
import { buildItemsCalcInput, emptyForm, emptyItem, type QuoteContext } from './form'
import { buildQuoteRecord } from './record'

const h = vi.hoisted(() => ({
  invoke: vi.fn(),
  cb: null as ((job: unknown) => void) | null,
}))
vi.mock('../cloud/supabase', () => ({ supabase: { functions: { invoke: h.invoke } } }))
const agent: Agent = {
  id: 'a1', name: 'PC', locationId: null, platform: 'win32', version: '1', capabilities: ['market:amazon'], presets: {},
  paused: false, lastSeen: new Date().toISOString(), createdAt: '',
}
vi.mock('../agents/useAgents', () => ({ useAgents: () => ({ agents: [agent], loading: false, error: null, online: true, refresh: async () => {} }) }))
vi.mock('../agents/jobsClient', () => ({
  createMarketJob: vi.fn(async () => ({ id: 'jm1' })),
  watchJob: vi.fn((_id: string, cb: (job: unknown) => void) => { h.cb = cb; return () => {} }),
}))

import { QuickQuoteScreen } from './QuickQuoteScreen'
import { TEST_PRINTERS, seedTestData } from '../test/fixtures'

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const session = { user: { id: 'u1' } } as Session
const ml: MarketSourceResult = { source: 'mercadolivre', status: 'ok', summary: { minCents: 3000, medianCents: 5000, maxCents: 8000, count: 12 }, listings: [], fallbackUrl: 'https://ml' }
const amazon: MarketSourceResult = { source: 'amazon', status: 'ok', summary: { minCents: 4000, medianCents: 6000, maxCents: 9000, count: 7 }, listings: [], fallbackUrl: 'https://amazon' }

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedTestData(db)
  h.invoke.mockResolvedValue({ data: { sources: [ml] }, error: null })
})

test('resultado da Amazon que chega depois atualiza o MarketSearch salvo', async () => {
  const form = { ...emptyForm(ctx), customer: 'Ana', description: 'Vaso', items: [{ ...emptyItem(ctx), hoursText: '1h', materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 20 }] }] }
  const q = await repo.quotes.save(buildQuoteRecord(form, ctx, calculateQuoteItems(buildItemsCalcInput(form, ctx)!)))
  render(
    <SessionContext.Provider value={session}>
      <MemoryRouter initialEntries={[`/orcamento/${q.id}`]}>
        <Routes><Route path="/orcamento/:id" element={<QuickQuoteScreen />} /></Routes>
      </MemoryRouter>
    </SessionContext.Provider>,
  )
  await userEvent.click(await screen.findByRole('button', { name: 'Comparar' }))
  await waitFor(async () => expect(await repo.marketSearches.list()).toHaveLength(1))
  await waitFor(() => expect(h.cb).not.toBeNull())
  act(() => h.cb?.({ id: 'jm1', status: 'done', result: amazon }))
  await waitFor(async () => {
    const [search] = await repo.marketSearches.list()
    expect(search.results.map((r) => r.source)).toEqual(['mercadolivre', 'amazon'])
  })
  expect(await repo.marketSearches.list()).toHaveLength(1)
})
