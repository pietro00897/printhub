import type { CalcItemsInput } from '../calc/calculateQuoteItems'
import { formatHours, parseHoursInput } from '../domain/duration'
import { newId } from '../domain/ids'
import { pricePerKgCents } from '../domain/money'
import type { CostSettings, Filament, ItemImage, PdfStyle, PrinterProfile, Quote, QuoteDiscount, QuoteMaterial, QuoteOverrides, SalesChannel } from '../domain/types'
import type { ParsedMaterial, ParsedSlice } from '../parser/types'
import { colorDistance, normalizeType } from '../filaments/match'
import { densityFor, gramsPerHourOf } from './estimate'
import { normalizeQuote } from './items'
import { defaultChannelId, defaultPrinterId } from './lastDefaults'

export interface QuoteContext {
  printers: PrinterProfile[]
  filaments: Filament[]
  channels: SalesChannel[]
  settings: CostSettings
}

export interface ItemForm {
  id: string
  name: string
  printerId: string
  hoursText: string
  laborHours: number
  quantity: number
  materials: QuoteMaterial[]
  unitPriceCents: number | null
  image: ItemImage | null
  estimated: boolean
}

export interface QuoteForm {
  id: string | null
  customer: string
  description: string
  channelId: string
  packagingCents: number
  shippingCents: number
  overrides: QuoteOverrides
  items: ItemForm[]
  /** null = automático (liga se algum item tem imagem). */
  showImages: boolean | null
  /** null = padrão das Config. */
  pdfStyle: PdfStyle | null
  /** null/ausente (rascunhos antigos) = sem desconto. */
  discount?: QuoteDiscount | null
}

export type MissingField = 'printerId' | 'hoursText' | 'materials'

export const filamentLabel = (f: Filament) => `${f.type} ${f.colorName} (${f.brand})`

const activeFilaments = (filaments: Filament[]) => filaments.filter((f) => !f.archived)

export function emptyItem(ctx: QuoteContext): ItemForm {
  return {
    id: newId(),
    name: '',
    printerId: defaultPrinterId(ctx.printers),
    hoursText: '',
    laborHours: 0,
    quantity: 1,
    materials: [{ filamentId: activeFilaments(ctx.filaments)[0]?.id ?? '', grams: 0 }],
    unitPriceCents: null,
    image: null,
    estimated: false,
  }
}

export function emptyForm(ctx: QuoteContext): QuoteForm {
  return {
    id: null,
    customer: '',
    description: '',
    channelId: defaultChannelId(ctx.channels),
    packagingCents: ctx.settings.packagingCents,
    shippingCents: 0,
    overrides: {},
    items: [emptyItem(ctx)],
    showImages: null,
    pdfStyle: null,
    discount: null,
  }
}

export function formFromQuote(q: Quote): QuoteForm {
  const n = normalizeQuote(q)
  return {
    id: q.id,
    customer: q.customer,
    description: q.description,
    channelId: q.channelId,
    packagingCents: q.packagingCents,
    shippingCents: q.shippingCents,
    overrides: q.overrides,
    items: n.items.map((item) => ({
      id: item.id,
      name: item.name,
      printerId: item.printerId,
      hoursText: item.printHours > 0 ? formatHours(item.printHours) : '',
      laborHours: item.laborHours,
      quantity: item.quantity,
      materials: item.materials,
      unitPriceCents: item.unitPriceCents,
      image: item.image ?? null,
      estimated: item.estimated ?? false,
    })),
    showImages: q.showImages ?? null,
    pdfStyle: q.pdfStyle ?? null,
    discount: q.discount ?? null,
  }
}

export function buildItemsCalcInput(form: QuoteForm, ctx: QuoteContext): CalcItemsInput | null {
  const channel = ctx.channels.find((c) => c.id === form.channelId)
  if (!channel) return null
  const items: CalcItemsInput['items'] = []
  for (const it of form.items) {
    const printer = ctx.printers.find((p) => p.id === it.printerId)
    if (!printer) return null
    items.push({
      id: it.id,
      quantity: it.quantity,
      laborHours: it.laborHours,
      unitPriceCents: it.unitPriceCents,
      machine: {
        materials: it.materials.map((m) => {
          const f = ctx.filaments.find((x) => x.id === m.filamentId)
          return { grams: m.grams, pricePerKgCents: f ? pricePerKgCents(f.pricePaidCents, f.spoolWeightG) : 0 }
        }),
        printHours: parseHoursInput(it.hoursText) ?? 0,
        printer,
        energyCentsPerKwh: ctx.settings.energyCentsPerKwh,
      },
    })
  }
  return {
    items,
    packagingCents: form.packagingCents,
    shippingCents: form.shippingCents,
    channel,
    laborCentsPerHour: ctx.settings.laborCentsPerHour,
    failureRatePct: form.overrides.failureRatePct ?? ctx.settings.failureRatePct,
    marginPct: form.overrides.marginPct ?? ctx.settings.marginPct,
    discount: form.discount ?? null,
    minOrderCents: ctx.settings.minOrderCents ?? 0,
  }
}

export function matchFilament(m: ParsedMaterial, filaments: Filament[]): Filament | undefined {
  const active = activeFilaments(filaments)
  const sameType = m.type ? active.filter((f) => normalizeType(f.type) === normalizeType(m.type!)) : []
  const pool = sameType.length ? sameType : active
  if (!m.colorHex) return pool[0]
  return [...pool].sort((a, b) => colorDistance(a.colorHex, m.colorHex!) - colorDistance(b.colorHex, m.colorHex!))[0]
}

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

export function applyParsedSlice(
  form: QuoteForm,
  itemId: string,
  parsed: ParsedSlice,
  ctx: QuoteContext,
): { form: QuoteForm; missing: MissingField[] } {
  const missing: MissingField[] = []
  const found = form.items.find((i) => i.id === itemId)
  if (!found) return { form, missing }
  const next = { ...found, estimated: false }

  const model = parsed.printerModel ? normalize(parsed.printerModel) : ''
  const printer = model ? ctx.printers.find((p) => model.includes(normalize(p.name)) || normalize(p.name).includes(model)) : undefined
  if (printer) next.printerId = printer.id
  else missing.push('printerId')

  if (parsed.hours !== undefined) next.hoursText = formatHours(parsed.hours)
  else missing.push('hoursText')

  const materials = parsed.materials
    .filter((m) => (m.grams ?? 0) > 0)
    .map((m) => ({ filamentId: matchFilament(m, ctx.filaments)?.id ?? '', grams: m.grams! }))
  if (materials.length) next.materials = materials
  else missing.push('materials')

  return { form: { ...form, items: form.items.map((i) => (i.id === itemId ? next : i)) }, missing }
}

/** Editar o tempo ou os gramas de um item estimado tira o selo "estimado"; trocar só o filamento não. */
export function withEstimateCleared(item: ItemForm, patch: Partial<ItemForm>): Partial<ItemForm> {
  if (!item.estimated || 'estimated' in patch) return patch
  const hoursChanged = patch.hoursText !== undefined && patch.hoursText !== item.hoursText
  const gramsChanged =
    patch.materials !== undefined &&
    (patch.materials.length !== item.materials.length || patch.materials.some((m, i) => m.grams !== item.materials[i].grams))
  return hoursChanged || gramsChanged ? { ...patch, estimated: false } : patch
}

/** Parte já fatiada de um item "mesa" misto: não escala pela densidade e não entra na conta de g/h. */
export interface ExactPart {
  hours: number
  materials: QuoteMaterial[]
}

const sumGrams = (ms: QuoteMaterial[]) => ms.reduce((s, m) => s + m.grams, 0)

/**
 * Patch final de um item: tira o selo como `withEstimateCleared` e, se o item segue estimado,
 * recalcula peso (troca de filamento) e tempo (troca de filamento ou de impressora) por razão,
 * sem precisar do volume. Item não estimado não é tocado.
 */
export function reestimate(item: ItemForm, patch: Partial<ItemForm>, ctx: QuoteContext, exact?: ExactPart): Partial<ItemForm> {
  const cleared = withEstimateCleared(item, patch)
  if (!item.estimated || cleared.estimated === false || 'estimated' in patch) return cleared

  const typeOf = (id: string) => ctx.filaments.find((f) => f.id === id)?.type
  let materials = patch.materials ?? item.materials
  const swapped =
    !!patch.materials &&
    patch.materials.length === item.materials.length &&
    patch.materials.some((m, i) => m.filamentId !== item.materials[i].filamentId)
  if (swapped) {
    materials = patch.materials!.map((m, i) => {
      const old = item.materials[i]
      if (m.filamentId === old.filamentId) return m
      const fixed = Math.min(old.grams, exact?.materials.find((e) => e.filamentId === old.filamentId)?.grams ?? 0)
      const ratio = densityFor(typeOf(m.filamentId)) / densityFor(typeOf(old.filamentId))
      return { ...m, grams: fixed + Math.round((old.grams - fixed) * ratio) }
    })
  }
  const printerChanged = patch.printerId !== undefined && patch.printerId !== item.printerId
  if (!swapped && !printerChanged) return cleared

  const printerId = patch.printerId ?? item.printerId
  const gph = gramsPerHourOf(ctx.printers.find((p) => p.id === printerId))
  const total = sumGrams(materials)
  const fixedGrams = exact ? Math.min(total, sumGrams(exact.materials)) : 0
  const hours = (exact?.hours ?? 0) + (total - fixedGrams) / gph
  return { ...cleared, ...(swapped && { materials }), hoursText: hours > 0 ? formatHours(hours) : '' }
}

/** Algum item tem tempo escrito que não deu pra ler ("abc", "4h75")? Salvar assim gravaria 0 h. */
export function hasUnreadableTime(form: Pick<QuoteForm, 'items'>): boolean {
  return form.items.some((it) => it.hoursText.trim() !== '' && parseHoursInput(it.hoursText) == null)
}
