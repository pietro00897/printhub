import { Capacitor } from '@capacitor/core'
import { clearClientOffer, offerClientFor } from '../clients/clientOffer'
import { clientNameKey, ensureClient, findClientByName } from '../clients/clients'
import { whatsappNumber } from '../clients/phone'
import { supabase } from '../cloud/supabase'
import { repo } from '../db/repo'
import type { Client, CostSettings, Quote, QuoteItemsBreakdown, QuoteStatus } from '../domain/types'
import { normalizeText } from '../filaments/match'
import { exportFile } from '../platform/exportFile'
import { openExternal } from '../platform/openExternal'
import { generateQuotePdf } from '../share/pdf'
import { askIfSent, clearSentQuestion } from '../share/sentQuestion'
import { uploadQuotePdf } from '../share/upload'
import { recordQuoteShared } from '../support/support'
import { buildWhatsAppText, type ShareItem, whatsappUrl } from '../share/whatsapp'
import type { QuoteContext, QuoteForm } from './form'
import { effectivePdfStyle, itemDisplayName, normalizeQuote, quoteTitle, showImagesOf } from './items'
import { rememberQuoteDefaults } from './lastDefaults'
import { buildQuoteRecord } from './record'

const totalOf = (q: Quote) => q.snapshot?.breakdown.finalPriceCents ?? 0

function shareItems(q: Quote): (ShareItem & { imageDataUrl: string | null })[] {
  const snap = q.snapshot?.items
  if (snap && snap.length) {
    const multi = snap.length > 1
    return snap.map((it, i) => ({
      name: multi ? itemDisplayName(it, i) : it.name,
      quantity: it.quantity,
      unitPriceCents: it.unitPriceCents,
      subtotalCents: it.subtotalCents,
      imageDataUrl: it.imageDataUrl ?? null,
    }))
  }
  const item = normalizeQuote(q).items[0]
  const total = totalOf(q)
  return [{ name: item.name, quantity: item.quantity, unitPriceCents: Math.round(total / item.quantity), subtotalCents: total, imageDataUrl: null }]
}

/**
 * Cliente cadastrado ligado ao orçamento: mantém a ligação de antes enquanto o nome não muda
 * (o cliente pode ter sido renomeado em Clientes) e, se não houver, procura pelo nome (mesma regra de repetido).
 */
async function linkedClient(customer: string, existing?: Quote): Promise<Client | undefined> {
  if (!clientNameKey(customer)) return undefined
  const clients = await repo.clients.list()
  if (existing?.clientId && clientNameKey(existing.customer) === clientNameKey(customer)) {
    const kept = clients.find((c) => c.id === existing.clientId)
    if (kept) return kept
  }
  return findClientByName(clients, customer)
}

/** Cliente do orçamento já salvo: pela ligação ou, em orçamentos antigos, pelo nome. */
async function clientOf(q: Quote): Promise<Client | undefined> {
  if (q.clientId) {
    const c = await repo.clients.get(q.clientId)
    if (c) return c
  }
  return clientNameKey(q.customer) ? findClientByName(await repo.clients.list(), q.customer) : undefined
}

export async function saveQuote(form: QuoteForm, ctx: QuoteContext, breakdown: QuoteItemsBreakdown, existing?: Quote): Promise<Quote> {
  const record = buildQuoteRecord(form, ctx, breakdown, existing)
  const client = await linkedClient(form.customer, existing)
  const saved = await repo.quotes.save(client ? { ...record, clientId: client.id } : record)
  // o próximo orçamento novo começa com a impressora e o canal deste
  rememberQuoteDefaults({ printerId: form.items[0]?.printerId || undefined, channelId: form.channelId || undefined })
  // nome novo: a tela oferece "Criar cliente"
  if (client) clearClientOffer(saved.id)
  else if (clientNameKey(form.customer)) offerClientFor(saved.id, form.customer)
  return saved
}

/** "Criar cliente" depois de salvar: cria (ou acha, sem duplicar) o cliente pelo nome do orçamento e liga os dois. */
export async function linkNewClient(quoteId: string, phone = ''): Promise<Quote> {
  const q = await repo.quotes.get(quoteId)
  if (!q) throw new Error('Orçamento não encontrado.')
  const client = await ensureClient(q.customer, phone)
  clearClientOffer(quoteId)
  return (await repo.quotes.update(quoteId, (cur) => (cur.clientId === client.id ? cur : { ...cur, clientId: client.id }))) ?? q
}

function pdfData(q: Quote, settings: CostSettings) {
  const normalized = normalizeQuote(q)
  const showImages = q.snapshot?.showImages ?? showImagesOf(normalized)
  return {
    data: {
      headerName: settings.headerName,
      headerContact: settings.headerContact,
      customer: q.customer,
      description: quoteTitle(normalized),
      items: shareItems(q),
      finalPriceCents: totalOf(q),
      validityDays: settings.quoteValidityDays,
      createdAt: q.createdAt,
      showImages,
    },
    style: effectivePdfStyle(normalized, settings),
  }
}

export async function ensurePdf(q: Quote, settings: CostSettings, userId: string): Promise<Quote> {
  if (q.pdfUrl) return q
  const { data, style } = pdfData(q, settings)
  const blob = await generateQuotePdf(data, style)
  const pdfUrl = await uploadQuotePdf(supabase, userId, q.publicToken, blob)
  return repo.quotes.save({ ...q, pdfUrl })
}

/** Nome do arquivo baixado: "orcamento-maria-silva.pdf" (sem acento nem símbolo). */
export function pdfFileName(q: Pick<Quote, 'customer'>): string {
  const slug = normalizeText(q.customer).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
  return slug ? `orcamento-${slug}.pdf` : 'orcamento.pdf'
}

/**
 * PDF gerado no aparelho, sem internet: baixa (PC/web) ou abre o compartilhar (celular).
 * No celular o PDF pode ter ido para o cliente, então o app pergunta se foi enviado.
 */
export async function downloadPdf(q: Quote, settings: CostSettings): Promise<Quote> {
  const { data, style } = pdfData(q, settings)
  const blob = await generateQuotePdf(data, style)
  await exportFile(pdfFileName(q), 'application/pdf', await blob.arrayBuffer())
  if (q.status === 'draft' && Capacitor.isNativePlatform()) askIfSent(q.id, 'pdf')
  else recordQuoteShared(q.id)
  return q
}

/** Abre o WhatsApp com o texto (e o link do PDF quando há internet). Não congela: a tela pergunta se foi enviado. */
export async function shareOnWhatsApp(q: Quote, settings: CostSettings, userId: string, online: boolean): Promise<Quote> {
  let quote = q
  if (online) {
    try {
      quote = await ensurePdf(quote, settings, userId)
    } catch {
      // Sem PDF: segue só com o texto, o orçamento não pode travar.
    }
  }
  const client = await clientOf(quote)
  await openExternal(
    whatsappUrl(
      buildWhatsAppText({
        headerName: settings.headerName,
        customer: quote.customer,
        description: quoteTitle(normalizeQuote(quote)),
        items: shareItems(quote),
        finalPriceCents: totalOf(quote),
        validityDays: settings.quoteValidityDays,
        pdfUrl: quote.pdfUrl,
      }),
      whatsappNumber(client?.phone),
    ),
  )
  // Rascunho: conta para o lembrete de apoio quando a pessoa confirmar que enviou (markQuoteSent).
  if (quote.status === 'draft') askIfSent(quote.id, 'whatsapp')
  else recordQuoteShared(quote.id)
  return quote
}

/** "Sim, enviei": congela o rascunho como Enviado (o que está salvo é o que foi para o cliente). */
export async function markQuoteSent(quoteId: string): Promise<Quote> {
  clearSentQuestion(quoteId)
  const q = await repo.quotes.update(quoteId, (cur) => (cur.status === 'draft' ? { ...cur, status: 'sent' } : cur))
  if (!q) throw new Error('Orçamento não encontrado.')
  recordQuoteShared(q.id)
  return q
}

/** Troca o status (lista de Orçamentos e os botões "Cliente aprovou/recusou" do orçamento). */
export async function setQuoteStatus(quoteId: string, status: QuoteStatus): Promise<Quote> {
  const q = await repo.quotes.update(quoteId, (cur) => (cur.status === status ? cur : { ...cur, status }))
  if (!q) throw new Error('Orçamento não encontrado.')
  return q
}

export async function openPdf(q: Quote, settings: CostSettings, userId: string): Promise<Quote> {
  const quote = await ensurePdf(q, settings, userId)
  await openExternal(quote.pdfUrl!)
  recordQuoteShared(quote.id)
  return quote
}
