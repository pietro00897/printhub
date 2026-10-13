import { parseHoursInput } from '../domain/duration'
import { newId, nowIso } from '../domain/ids'
import { pricePerKgCents } from '../domain/money'
import type { CalcBreakdown, Quote, QuoteSnapshot } from '../domain/types'
import { filamentLabel, type QuoteContext, type QuoteForm } from './form'

export function makeSnapshot(form: QuoteForm, ctx: QuoteContext, breakdown: CalcBreakdown): QuoteSnapshot {
  return {
    breakdown,
    printerName: ctx.printers.find((p) => p.id === form.printerId)?.name ?? '',
    channelName: ctx.channels.find((c) => c.id === form.channelId)?.name ?? '',
    materials: form.materials.map((m) => {
      const f = ctx.filaments.find((x) => x.id === m.filamentId)
      return {
        label: f ? filamentLabel(f) : 'Filamento removido',
        grams: m.grams,
        pricePerKgCents: f ? pricePerKgCents(f.pricePaidCents, f.spoolWeightG) : 0,
      }
    }),
    energyCentsPerKwh: ctx.settings.energyCentsPerKwh,
    laborCentsPerHour: ctx.settings.laborCentsPerHour,
    failureRatePct: form.overrides.failureRatePct ?? ctx.settings.failureRatePct,
    marginPct: form.overrides.marginPct ?? ctx.settings.marginPct,
  }
}

export function newPublicToken(): string {
  return crypto.randomUUID().replace(/-/g, '')
}

// O PDF só mostra cliente, descrição, quantidade e preço final: se nada disso mudou, o link continua válido.
function keepsPdf(existing: Quote, form: QuoteForm, breakdown: CalcBreakdown): boolean {
  return (
    existing.customer === form.customer &&
    existing.description === form.description &&
    existing.quantity === form.quantity &&
    existing.snapshot?.breakdown.finalPriceCents === breakdown.finalPriceCents
  )
}

export function buildQuoteRecord(form: QuoteForm, ctx: QuoteContext, breakdown: CalcBreakdown, existing?: Quote, now = nowIso()): Quote {
  return {
    id: existing?.id ?? form.id ?? newId(),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    deleted: false,
    status: existing?.status ?? 'draft',
    publicToken: existing?.publicToken ?? newPublicToken(),
    pdfUrl: existing && keepsPdf(existing, form, breakdown) ? existing.pdfUrl : null,
    customer: form.customer,
    description: form.description,
    quantity: form.quantity,
    channelId: form.channelId,
    printerId: form.printerId,
    printHours: parseHoursInput(form.hoursText) ?? 0,
    laborHours: form.laborHours,
    packagingCents: form.packagingCents,
    shippingCents: form.shippingCents,
    materials: form.materials,
    overrides: form.overrides,
    finalPriceCents: form.finalPriceCents,
    snapshot: makeSnapshot(form, ctx, breakdown),
  }
}

export function duplicateQuote(q: Quote, now = nowIso()): Quote {
  return { ...q, id: newId(), status: 'draft', publicToken: newPublicToken(), pdfUrl: null, createdAt: now, updatedAt: now }
}
