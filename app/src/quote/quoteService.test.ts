import { beforeEach, expect, test, vi } from 'vitest'
import { calculateQuoteItems } from '../calc/calculateQuoteItems'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import { openExternal } from '../platform/openExternal'
import { uploadQuotePdf } from '../share/upload'
import { buildItemsCalcInput, emptyForm, emptyItem, type QuoteContext } from './form'
import { addClients, ensureClient } from '../clients/clients'
import { isClientOffered, resetClientOffers } from '../clients/clientOffer'
import { exportFile } from '../platform/exportFile'
import { generateQuotePdf } from '../share/pdf'
import { clearSentQuestion, pendingSentQuestion } from '../share/sentQuestion'
import { downloadPdf, linkNewClient, markQuoteSent, pdfFileName, saveQuote, setQuoteStatus, shareOnWhatsApp } from './quoteService'
import { TEST_PRINTERS } from '../test/fixtures'

vi.mock('../platform/openExternal', () => ({ openExternal: vi.fn().mockResolvedValue(undefined) }))
vi.mock('../share/upload', () => ({ uploadQuotePdf: vi.fn().mockResolvedValue('https://cdn/u1/t.pdf') }))
vi.mock('../cloud/supabase', () => ({ supabase: {} }))
vi.mock('../platform/exportFile', () => ({ exportFile: vi.fn().mockResolvedValue(undefined) }))
vi.mock('../share/pdf', () => ({ generateQuotePdf: vi.fn(async () => new Blob(['%PDF-1.4'], { type: 'application/pdf' })) }))

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const form = { ...emptyForm(ctx), customer: 'Ana', description: 'Vaso', items: [{ ...emptyItem(ctx), hoursText: '1h', materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 20 }] }] }

beforeEach(async () => {
  vi.clearAllMocks()
  clearSentQuestion()
  resetClientOffers()
  await db.delete()
  await db.open()
})

test('online: gera PDF, abre o WhatsApp com o link e pergunta se enviou (sem congelar ainda)', async () => {
  const draft = await saveQuote(form, ctx, calculateQuoteItems(buildItemsCalcInput(form, ctx)!))
  const shared = await shareOnWhatsApp(draft, SEED_SETTINGS, 'u1', true)
  expect(uploadQuotePdf).toHaveBeenCalledOnce()
  const url = vi.mocked(openExternal).mock.calls[0][0]
  expect(url.startsWith('https://wa.me/?text=')).toBe(true)
  expect(decodeURIComponent(url)).toContain('https://cdn/u1/t.pdf')
  expect(shared.status).toBe('draft')
  expect((await repo.quotes.get(draft.id))?.status).toBe('draft')
  expect(pendingSentQuestion(draft.id)?.via).toBe('whatsapp')
  // "Sim, enviei" congela como hoje
  expect((await markQuoteSent(draft.id)).status).toBe('sent')
  expect((await repo.quotes.get(draft.id))?.status).toBe('sent')
  expect(pendingSentQuestion(draft.id)).toBeNull()
})

test('offline: envia só o texto, sem upload', async () => {
  const draft = await saveQuote(form, ctx, calculateQuoteItems(buildItemsCalcInput(form, ctx)!))
  await shareOnWhatsApp(draft, SEED_SETTINGS, 'u1', false)
  expect(uploadQuotePdf).not.toHaveBeenCalled()
  expect(decodeURIComponent(vi.mocked(openExternal).mock.calls[0][0])).not.toContain('Orçamento completo')
})

const calc = (f: typeof form) => calculateQuoteItems(buildItemsCalcInput(f, ctx)!)

test('"Não enviei" (ou não responder) deixa o rascunho como está', async () => {
  const draft = await saveQuote(form, ctx, calc(form))
  await shareOnWhatsApp(draft, SEED_SETTINGS, 'u1', false)
  clearSentQuestion(draft.id)
  expect((await repo.quotes.get(draft.id))?.status).toBe('draft')
})

test('cliente cadastrado com WhatsApp: liga o orçamento ao cliente e abre a conversa direto com o número', async () => {
  const ana = await ensureClient('Ana', '(32) 99999-1234')
  const draft = await saveQuote({ ...form, customer: 'ana ' }, ctx, calc(form))
  expect(draft.clientId).toBe(ana.id)
  expect(isClientOffered(draft.id)).toBe(false)
  await shareOnWhatsApp(draft, SEED_SETTINGS, 'u1', false)
  expect(vi.mocked(openExternal).mock.calls[0][0].startsWith('https://wa.me/5532999991234?text=')).toBe(true)
})

test('sem número salvo continua abrindo o WhatsApp sem destinatário', async () => {
  await addClients(['Ana'])
  const draft = await saveQuote(form, ctx, calc(form))
  await shareOnWhatsApp(draft, SEED_SETTINGS, 'u1', false)
  expect(vi.mocked(openExternal).mock.calls[0][0].startsWith('https://wa.me/?text=')).toBe(true)
})

test('a ligação continua quando o cliente é renomeado em Clientes e some quando o nome do orçamento muda', async () => {
  const ana = await ensureClient('Ana')
  const draft = await saveQuote(form, ctx, calc(form))
  await repo.clients.update(ana.id, (c) => ({ ...c, name: 'Ana Souza' }))
  const again = await saveQuote(form, ctx, calc(form), draft)
  expect(again.clientId).toBe(ana.id)
  const other = await saveQuote({ ...form, customer: 'Bruno' }, ctx, calc(form), again)
  expect(other.clientId).toBeUndefined()
})

test('nome novo: oferece criar o cliente; criar não duplica e liga o orçamento', async () => {
  const draft = await saveQuote({ ...form, customer: 'Bruno' }, ctx, calc(form))
  expect(draft.clientId).toBeUndefined()
  expect(isClientOffered(draft.id)).toBe(true)
  const linked = await linkNewClient(draft.id, '32 98888-7777')
  const clients = await repo.clients.list()
  expect(clients).toHaveLength(1)
  expect(clients[0]).toMatchObject({ name: 'Bruno', phone: '32 98888-7777' })
  expect(linked.clientId).toBe(clients[0].id)
  expect(isClientOffered(draft.id)).toBe(false)
  // de novo (ou outro orçamento com "bruno"): reaproveita o mesmo cliente
  const second = await saveQuote({ ...form, customer: 'BRUNO' }, ctx, calc(form))
  await linkNewClient(second.id)
  expect(await repo.clients.list()).toHaveLength(1)
})

test('Cliente aprovou / recusou troca o status do orçamento salvo', async () => {
  const draft = await saveQuote(form, ctx, calc(form))
  await markQuoteSent(draft.id)
  expect((await setQuoteStatus(draft.id, 'approved')).status).toBe('approved')
  expect((await setQuoteStatus(draft.id, 'rejected')).status).toBe('rejected')
  expect((await repo.quotes.get(draft.id))?.status).toBe('rejected')
})

test('Baixar PDF: gera no aparelho e salva/compartilha sem subir para a nuvem', async () => {
  const draft = await saveQuote({ ...form, customer: 'João Gonçalves' }, ctx, calc(form))
  await downloadPdf(draft, SEED_SETTINGS)
  expect(generateQuotePdf).toHaveBeenCalledOnce()
  expect(uploadQuotePdf).not.toHaveBeenCalled()
  const [name, mime, data] = vi.mocked(exportFile).mock.calls[0]
  expect(name).toBe('orcamento-joao-goncalves.pdf')
  expect(mime).toBe('application/pdf')
  expect(data.byteLength).toBeGreaterThan(0)
  // no PC/web é só um download: não pergunta se enviou
  expect(pendingSentQuestion(draft.id)).toBeNull()
  expect((await repo.quotes.get(draft.id))?.pdfUrl).toBeNull()
})

test('nome do arquivo sem cliente', () => {
  expect(pdfFileName({ customer: '' })).toBe('orcamento.pdf')
  expect(pdfFileName({ customer: '  ' })).toBe('orcamento.pdf')
})
