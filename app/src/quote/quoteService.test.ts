import { beforeEach, expect, test, vi } from 'vitest'
import { calculateQuoteItems } from '../calc/calculateQuoteItems'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import { openExternal } from '../platform/openExternal'
import { uploadQuotePdf } from '../share/upload'
import { buildItemsCalcInput, emptyForm, emptyItem, type QuoteContext } from './form'
import { saveQuote, shareOnWhatsApp } from './quoteService'
import { TEST_PRINTERS } from '../test/fixtures'

vi.mock('../platform/openExternal', () => ({ openExternal: vi.fn().mockResolvedValue(undefined) }))
vi.mock('../share/upload', () => ({ uploadQuotePdf: vi.fn().mockResolvedValue('https://cdn/u1/t.pdf') }))
vi.mock('../cloud/supabase', () => ({ supabase: {} }))

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const form = { ...emptyForm(ctx), customer: 'Ana', description: 'Vaso', items: [{ ...emptyItem(ctx), hoursText: '1h', materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 20 }] }] }

beforeEach(async () => {
  vi.clearAllMocks()
  await db.delete()
  await db.open()
})

test('online: gera PDF, abre o WhatsApp com o link e marca como enviado', async () => {
  const draft = await saveQuote(form, ctx, calculateQuoteItems(buildItemsCalcInput(form, ctx)!))
  const sent = await shareOnWhatsApp(draft, SEED_SETTINGS, 'u1', true)
  expect(uploadQuotePdf).toHaveBeenCalledOnce()
  const url = vi.mocked(openExternal).mock.calls[0][0]
  expect(url.startsWith('https://wa.me/?text=')).toBe(true)
  expect(decodeURIComponent(url)).toContain('https://cdn/u1/t.pdf')
  expect(sent.status).toBe('sent')
  expect((await repo.quotes.get(draft.id))?.status).toBe('sent')
})

test('offline: envia só o texto, sem upload', async () => {
  const draft = await saveQuote(form, ctx, calculateQuoteItems(buildItemsCalcInput(form, ctx)!))
  await shareOnWhatsApp(draft, SEED_SETTINGS, 'u1', false)
  expect(uploadQuotePdf).not.toHaveBeenCalled()
  expect(decodeURIComponent(vi.mocked(openExternal).mock.calls[0][0])).not.toContain('Orçamento completo')
})
