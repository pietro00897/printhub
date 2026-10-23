import type { CalcInput } from '../calc/calculateQuote'
import { formatHours, parseHoursInput } from '../domain/duration'
import { pricePerKgCents } from '../domain/money'
import type { CostSettings, Filament, PrinterProfile, Quote, QuoteMaterial, QuoteOverrides, SalesChannel } from '../domain/types'
import type { ParsedMaterial, ParsedSlice } from '../parser/types'
import { normalizeQuote } from './items'

export interface QuoteContext {
  printers: PrinterProfile[]
  filaments: Filament[]
  channels: SalesChannel[]
  settings: CostSettings
}

export interface QuoteForm {
  id: string | null
  customer: string
  description: string
  printerId: string
  channelId: string
  materials: QuoteMaterial[]
  hoursText: string
  laborHours: number
  quantity: number
  packagingCents: number
  shippingCents: number
  overrides: QuoteOverrides
  finalPriceCents: number | null
}

export type MissingField = 'printerId' | 'hoursText' | 'materials'

export const filamentLabel = (f: Filament) => `${f.type} ${f.colorName} (${f.brand})`

const activeFilaments = (filaments: Filament[]) => filaments.filter((f) => !f.archived)

export function emptyForm(ctx: QuoteContext): QuoteForm {
  return {
    id: null,
    customer: '',
    description: '',
    printerId: ctx.printers[0]?.id ?? '',
    channelId: ctx.channels[0]?.id ?? '',
    materials: [{ filamentId: activeFilaments(ctx.filaments)[0]?.id ?? '', grams: 0 }],
    hoursText: '',
    laborHours: 0,
    quantity: 1,
    packagingCents: ctx.settings.packagingCents,
    shippingCents: 0,
    overrides: {},
    finalPriceCents: null,
  }
}

export function formFromQuote(q: Quote): QuoteForm {
  const item = normalizeQuote(q).items[0]
  return {
    id: q.id,
    customer: q.customer,
    description: q.description,
    printerId: item.printerId,
    channelId: q.channelId,
    materials: item.materials,
    hoursText: item.printHours > 0 ? formatHours(item.printHours) : '',
    laborHours: item.laborHours,
    quantity: item.quantity,
    packagingCents: q.packagingCents,
    shippingCents: q.shippingCents,
    overrides: q.overrides,
    finalPriceCents: q.finalPriceCents ?? null,
  }
}

export function buildCalcInput(form: QuoteForm, ctx: QuoteContext): CalcInput | null {
  const printer = ctx.printers.find((p) => p.id === form.printerId)
  const channel = ctx.channels.find((c) => c.id === form.channelId)
  if (!printer || !channel) return null
  return {
    materials: form.materials.map((m) => {
      const f = ctx.filaments.find((x) => x.id === m.filamentId)
      return { grams: m.grams, pricePerKgCents: f ? pricePerKgCents(f.pricePaidCents, f.spoolWeightG) : 0 }
    }),
    printHours: parseHoursInput(form.hoursText) ?? 0,
    laborHours: form.laborHours,
    quantity: form.quantity,
    packagingCents: form.packagingCents,
    shippingCents: form.shippingCents,
    printer,
    channel,
    energyCentsPerKwh: ctx.settings.energyCentsPerKwh,
    laborCentsPerHour: ctx.settings.laborCentsPerHour,
    failureRatePct: form.overrides.failureRatePct ?? ctx.settings.failureRatePct,
    marginPct: form.overrides.marginPct ?? ctx.settings.marginPct,
    finalPriceCents: form.finalPriceCents,
  }
}

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function colorDistance(a: string, b: string): number {
  const ra = hexToRgb(a)
  const rb = hexToRgb(b)
  if (!ra || !rb) return Number.POSITIVE_INFINITY
  return Math.hypot(ra[0] - rb[0], ra[1] - rb[1], ra[2] - rb[2])
}

export function matchFilament(m: ParsedMaterial, filaments: Filament[]): Filament | undefined {
  const active = activeFilaments(filaments)
  const sameType = m.type ? active.filter((f) => f.type.toLowerCase() === m.type!.toLowerCase()) : []
  const pool = sameType.length ? sameType : active
  if (!m.colorHex) return pool[0]
  return [...pool].sort((a, b) => colorDistance(a.colorHex, m.colorHex!) - colorDistance(b.colorHex, m.colorHex!))[0]
}

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

export function applyParsedSlice(form: QuoteForm, parsed: ParsedSlice, ctx: QuoteContext): { form: QuoteForm; missing: MissingField[] } {
  const missing: MissingField[] = []
  const next = { ...form }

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

  return { form: next, missing }
}
