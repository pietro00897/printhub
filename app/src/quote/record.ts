import { parseHoursInput } from '../domain/duration'
import { newId, nowIso } from '../domain/ids'
import { pricePerKgCents } from '../domain/money'
import type { CalcBreakdown, Quote, QuoteItem, QuoteItemsBreakdown, QuoteSnapshot, SnapshotItem } from '../domain/types'
import { filamentLabel, type ItemForm, type QuoteContext, type QuoteForm } from './form'
import { normalizeQuote, quoteTitle, showImagesOf } from './items'

function snapshotItem(it: ItemForm, ctx: QuoteContext, breakdown: QuoteItemsBreakdown): SnapshotItem {
  const b = breakdown.items.find((x) => x.itemId === it.id)
  return {
    itemId: it.id,
    name: it.name,
    printerName: ctx.printers.find((p) => p.id === it.printerId)?.name ?? '',
    quantity: it.quantity,
    materials: it.materials.map((m) => {
      const f = ctx.filaments.find((x) => x.id === m.filamentId)
      return {
        label: f ? filamentLabel(f) : 'Filamento removido',
        grams: m.grams,
        pricePerKgCents: f ? pricePerKgCents(f.pricePaidCents, f.spoolWeightG) : 0,
      }
    }),
    costCents: b?.costCents ?? 0,
    unitPriceCents: b?.unitPriceCents ?? 0,
    subtotalCents: b?.subtotalCents ?? 0,
    imageDataUrl: it.image?.dataUrl ?? null,
  }
}

export function makeSnapshot(form: QuoteForm, ctx: QuoteContext, breakdown: QuoteItemsBreakdown): QuoteSnapshot {
  return {
    breakdown,
    items: form.items.map((it) => snapshotItem(it, ctx, breakdown)),
    channelName: ctx.channels.find((c) => c.id === form.channelId)?.name ?? '',
    energyCentsPerKwh: ctx.settings.energyCentsPerKwh,
    laborCentsPerHour: ctx.settings.laborCentsPerHour,
    failureRatePct: form.overrides.failureRatePct ?? ctx.settings.failureRatePct,
    marginPct: form.overrides.marginPct ?? ctx.settings.marginPct,
    showImages: showImagesOf(form),
    pdfStyle: form.pdfStyle,
  }
}

export function newPublicToken(): string {
  return crypto.randomUUID().replace(/-/g, '')
}

// O PDF só mostra cliente, descrição, imagens/estilo e, por item, nome, quantidade e subtotal: se nada disso mudou, o link continua válido.
// O estilo padrão das Config pode mudar sem invalidar o link: o PDF salvo continua válido até o orçamento mudar.
function keepsPdf(existing: Quote, form: QuoteForm, breakdown: QuoteItemsBreakdown): boolean {
  if (existing.customer !== form.customer || existing.description !== form.description) return false
  const oldQuote = normalizeQuote(existing)
  if (showImagesOf(oldQuote) !== showImagesOf(form)) return false
  // Sem imagem visível todo estilo gera o mesmo PDF (placa): só compara o estilo quando há imagem.
  if (showImagesOf(form) && (existing.pdfStyle ?? null) !== form.pdfStyle) return false
  if (form.items.some((it, i) => (oldQuote.items[i]?.image?.dataUrl ?? null) !== (it.image?.dataUrl ?? null))) return false
  const old = existing.snapshot?.items
  if (old) {
    return (
      old.length === form.items.length &&
      form.items.every((it, i) => {
        const sub = breakdown.items.find((x) => x.itemId === it.id)?.subtotalCents
        return old[i].name === it.name && old[i].quantity === it.quantity && old[i].subtotalCents === sub
      })
    )
  }
  const legacy = normalizeQuote(existing).items
  return (
    legacy.length === 1 &&
    form.items.length === 1 &&
    legacy[0].quantity === form.items[0].quantity &&
    existing.snapshot?.breakdown.finalPriceCents === breakdown.finalPriceCents
  )
}

/**
 * Campos da peça única, espelhados do item 1 e do total do pedido. Existem só para versões antigas do app
 * (que ainda leem esses campos ao sincronizar); `normalizeQuote` prefere sempre `items`.
 */
function legacyMirror(items: QuoteItem[], orderFinalCents: number | null, discounted = false): Pick<Quote, 'quantity' | 'printerId' | 'printHours' | 'laborHours' | 'materials' | 'finalPriceCents'> {
  const first = items[0]
  return {
    quantity: first.quantity,
    printerId: first.printerId,
    printHours: first.printHours,
    laborHours: first.laborHours,
    materials: first.materials,
    // Com desconto o preço do item é o de antes dele: apps antigos (e o projeto) recebem o total já com desconto.
    finalPriceCents: items.length >= 2 || discounted ? orderFinalCents : first.unitPriceCents != null ? Math.round(first.unitPriceCents * first.quantity) : null,
  }
}

export function buildQuoteRecord(form: QuoteForm, ctx: QuoteContext, breakdown: QuoteItemsBreakdown, existing?: Quote, now = nowIso()): Quote {
  const items: QuoteItem[] = form.items.map((it) => ({
    id: it.id,
    name: it.name,
    printerId: it.printerId,
    printHours: parseHoursInput(it.hoursText) ?? 0,
    laborHours: it.laborHours,
    quantity: it.quantity,
    materials: it.materials,
    unitPriceCents: it.unitPriceCents,
    image: it.image,
    ...(it.estimated && { estimated: true }),
  }))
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
    channelId: form.channelId,
    packagingCents: form.packagingCents,
    shippingCents: form.shippingCents,
    overrides: form.overrides,
    items,
    ...(form.showImages != null && { showImages: form.showImages }),
    pdfStyle: form.pdfStyle,
    // Só grava quando há desconto: orçamentos sem desconto ficam iguais aos de antes.
    ...(form.discount && form.discount.value > 0 && { discount: form.discount }),
    ...legacyMirror(items, breakdown.finalPriceCents, !!breakdown.discountCents),
    snapshot: makeSnapshot(form, ctx, breakdown),
  }
}

const COPY_SUFFIX = ' (cópia)'

const hasItems = (b: CalcBreakdown): b is QuoteItemsBreakdown => 'items' in b

export function duplicateQuote(q: Quote, now = nowIso()): Quote {
  const n = normalizeQuote(q)
  const ids = new Map(n.items.map((it) => [it.id, newId()]))
  const remap = (id: string) => ids.get(id) ?? id
  const s = n.snapshot
  const snapshot = s && {
    ...s,
    items: s.items?.map((x) => ({ ...x, itemId: remap(x.itemId) })),
    breakdown: hasItems(s.breakdown) ? { ...s.breakdown, items: s.breakdown.items.map((x) => ({ ...x, itemId: remap(x.itemId) })) } : s.breakdown,
  }
  // Os campos antigos são refeitos a partir dos itens da cópia (espelho para apps antigos).
  let items = n.items.map((it) => ({ ...it, id: remap(it.id) }))
  // A cópia se distingue na lista: " (cópia)" na descrição; sem descrição, no nome do item único.
  let description = n.description
  if (description.trim()) description = `${description.trim()}${COPY_SUFFIX}`
  else if (items.length === 1 && items[0].name.trim()) items = [{ ...items[0], name: `${items[0].name.trim()}${COPY_SUFFIX}` }]
  else if (quoteTitle({ description, items })) description = `${quoteTitle({ description, items })}${COPY_SUFFIX}`
  return {
    ...n,
    description,
    items,
    ...legacyMirror(items, s?.breakdown.finalPriceCents ?? null, !!s?.breakdown.discountCents),
    snapshot,
    id: newId(),
    status: 'draft',
    publicToken: newPublicToken(),
    pdfUrl: null,
    createdAt: now,
    updatedAt: now,
  }
}
