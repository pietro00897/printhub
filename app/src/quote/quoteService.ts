import { supabase } from '../cloud/supabase'
import { repo } from '../db/repo'
import type { CostSettings, Quote, QuoteItemsBreakdown } from '../domain/types'
import { openExternal } from '../platform/openExternal'
import { generateQuotePdf } from '../share/pdf'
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

export async function saveQuote(form: QuoteForm, ctx: QuoteContext, breakdown: QuoteItemsBreakdown, existing?: Quote): Promise<Quote> {
  const saved = await repo.quotes.save(buildQuoteRecord(form, ctx, breakdown, existing))
  // o próximo orçamento novo começa com a impressora e o canal deste
  rememberQuoteDefaults({ printerId: form.items[0]?.printerId || undefined, channelId: form.channelId || undefined })
  return saved
}

export async function ensurePdf(q: Quote, settings: CostSettings, userId: string): Promise<Quote> {
  if (q.pdfUrl) return q
  const normalized = normalizeQuote(q)
  const showImages = q.snapshot?.showImages ?? showImagesOf(normalized)
  const blob = await generateQuotePdf({
    headerName: settings.headerName,
    headerContact: settings.headerContact,
    customer: q.customer,
    description: quoteTitle(normalized),
    items: shareItems(q),
    finalPriceCents: totalOf(q),
    validityDays: settings.quoteValidityDays,
    createdAt: q.createdAt,
    showImages,
  }, effectivePdfStyle(normalized, settings))
  const pdfUrl = await uploadQuotePdf(supabase, userId, q.publicToken, blob)
  return repo.quotes.save({ ...q, pdfUrl })
}

export async function shareOnWhatsApp(q: Quote, settings: CostSettings, userId: string, online: boolean): Promise<Quote> {
  let quote = q
  if (online) {
    try {
      quote = await ensurePdf(quote, settings, userId)
    } catch {
      // Sem PDF: segue só com o texto, o orçamento não pode travar.
    }
  }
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
    ),
  )
  if (quote.status === 'draft') quote = await repo.quotes.save({ ...quote, status: 'sent' })
  recordQuoteShared(quote.id)
  return quote
}

export async function openPdf(q: Quote, settings: CostSettings, userId: string): Promise<Quote> {
  const quote = await ensurePdf(q, settings, userId)
  await openExternal(quote.pdfUrl!)
  recordQuoteShared(quote.id)
  return quote
}
