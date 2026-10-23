import { supabase } from '../cloud/supabase'
import { repo } from '../db/repo'
import type { CostSettings, Quote, QuoteItemsBreakdown } from '../domain/types'
import { openExternal } from '../platform/openExternal'
import { generateQuotePdf } from '../share/pdf'
import { uploadQuotePdf } from '../share/upload'
import { buildWhatsAppText, whatsappUrl } from '../share/whatsapp'
import type { QuoteContext, QuoteForm } from './form'
import { normalizeQuote, quoteTitle } from './items'
import { buildQuoteRecord } from './record'

const totalOf = (q: Quote) => q.snapshot?.breakdown.finalPriceCents ?? 0

export function saveQuote(form: QuoteForm, ctx: QuoteContext, breakdown: QuoteItemsBreakdown, existing?: Quote): Promise<Quote> {
  return repo.quotes.save(buildQuoteRecord(form, ctx, breakdown, existing))
}

export async function ensurePdf(q: Quote, settings: CostSettings, userId: string): Promise<Quote> {
  if (q.pdfUrl) return q
  const blob = generateQuotePdf({
    headerName: settings.headerName,
    headerContact: settings.headerContact,
    customer: q.customer,
    description: quoteTitle(normalizeQuote(q)),
    quantity: normalizeQuote(q).items[0].quantity,
    finalPriceCents: totalOf(q),
    validityDays: settings.quoteValidityDays,
    createdAt: q.createdAt,
  })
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
        quantity: normalizeQuote(quote).items[0].quantity,
        finalPriceCents: totalOf(quote),
        validityDays: settings.quoteValidityDays,
        pdfUrl: quote.pdfUrl,
      }),
    ),
  )
  if (quote.status === 'draft') quote = await repo.quotes.save({ ...quote, status: 'sent' })
  return quote
}

export async function openPdf(q: Quote, settings: CostSettings, userId: string): Promise<Quote> {
  const quote = await ensurePdf(q, settings, userId)
  await openExternal(quote.pdfUrl!)
  return quote
}
