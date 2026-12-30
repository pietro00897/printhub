import { calculateProject, type ProjectCalcInput } from '../calc/calculateProject'
import { CalcError } from '../calc/calculateQuote'
import { formatHours } from '../domain/duration'
import { newId, nowIso } from '../domain/ids'
import { pricePerKgCents } from '../domain/money'
import { FROZEN_PROJECT_STATUSES } from '../domain/types'
import type { Part, PartStatus, PartWaste, Project, ProjectBreakdown, ProjectSnapshot, ProjectStatus, Quote } from '../domain/types'
import type { ParsedSlice } from '../parser/types'
import { normalizeQuote, quoteTitle } from '../quote/items'
import { applyParsedSlice, emptyForm, emptyItem, filamentLabel, type QuoteContext } from '../quote/form'

const NO_PRINTER = { powerW: 0, purchaseCents: 0, lifeHours: 0, maintenanceCentsPerHour: 0 }

export function newPart(ctx: QuoteContext, name = 'Peça 1'): Part {
  return {
    id: newId(),
    name,
    printerId: ctx.printers[0]?.id ?? '',
    printHours: 0,
    quantity: 1,
    reprints: 0,
    materials: [{ filamentId: ctx.filaments.find((f) => !f.archived)?.id ?? '', grams: 0 }],
    status: 'todo',
    fileIds: [],
  }
}

export function newProject(ctx: QuoteContext, now = nowIso()): Project {
  return {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    deleted: false,
    name: '',
    customer: '',
    quoteId: null,
    status: 'approved',
    channelId: ctx.channels[0]?.id ?? '',
    laborHours: 0,
    packagingCents: ctx.settings.packagingCents,
    shippingCents: 0,
    overrides: {},
    finalPriceCents: null,
    dueDate: null,
    notes: '',
    parts: [newPart(ctx)],
    files: [],
    snapshot: null,
  }
}

export function projectFromQuote(q: Quote, now = nowIso()): Project {
  const nq = normalizeQuote(q)
  return {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    deleted: false,
    name: quoteTitle(nq) || 'Projeto',
    customer: q.customer,
    ...(q.clientId ? { clientId: q.clientId } : {}),
    quoteId: q.id,
    status: 'approved',
    channelId: q.channelId,
    laborHours: nq.items.reduce((sum, item) => sum + item.laborHours * item.quantity, 0), // orçamento: por unidade; projeto: total
    packagingCents: q.packagingCents,
    shippingCents: q.shippingCents,
    overrides: q.overrides,
    finalPriceCents: q.finalPriceCents ?? q.snapshot?.breakdown.finalPriceCents ?? null,
    dueDate: null,
    notes: '',
    parts: nq.items.map((item, i) => ({
      id: newId(),
      name: item.name || q.description || `Peça ${i + 1}`,
      printerId: item.printerId,
      printHours: item.printHours,
      quantity: item.quantity,
      reprints: 0,
      materials: item.materials,
      status: 'todo' as const,
      fileIds: [],
    })),
    files: [],
    snapshot: null,
  }
}

export function buildProjectCalcInput(p: Project, ctx: QuoteContext): ProjectCalcInput | null {
  const channel = ctx.channels.find((c) => c.id === p.channelId)
  if (!channel) return null
  return {
    parts: p.parts.map((part) => ({
      id: part.id,
      copies: part.quantity + part.reprints,
      // taxa por unidade do canal conta as peças pedidas, não as reimpressões
      quantity: part.quantity,
      wasteCents: partWasteCents(part),
      machine: {
        materials: part.materials.map((m) => {
          const f = ctx.filaments.find((x) => x.id === m.filamentId)
          return { grams: m.grams, pricePerKgCents: f ? pricePerKgCents(f.pricePaidCents, f.spoolWeightG) : 0 }
        }),
        printHours: part.printHours,
        printer: ctx.printers.find((x) => x.id === part.printerId) ?? NO_PRINTER,
        energyCentsPerKwh: ctx.settings.energyCentsPerKwh,
      },
    })),
    laborHours: p.laborHours,
    laborCentsPerHour: ctx.settings.laborCentsPerHour,
    packagingCents: p.packagingCents,
    shippingCents: p.shippingCents,
    channel,
    failureRatePct: p.overrides.failureRatePct ?? ctx.settings.failureRatePct,
    marginPct: p.overrides.marginPct ?? ctx.settings.marginPct,
    finalPriceCents: p.finalPriceCents,
  }
}

function calculate(p: Project, ctx: QuoteContext): ProjectBreakdown | null {
  const input = buildProjectCalcInput(p, ctx)
  if (!input) return null
  try {
    return calculateProject(input)
  } catch (e) {
    if (e instanceof CalcError) return null
    throw e
  }
}

export function projectBreakdown(p: Project, ctx: QuoteContext): ProjectBreakdown | null {
  return p.snapshot ? p.snapshot.breakdown : calculate(p, ctx)
}

function makeProjectSnapshot(p: Project, ctx: QuoteContext, breakdown: ProjectBreakdown): ProjectSnapshot {
  return {
    breakdown,
    channelName: ctx.channels.find((c) => c.id === p.channelId)?.name ?? '',
    parts: p.parts.map((part) => ({
      partId: part.id,
      printerName: ctx.printers.find((x) => x.id === part.printerId)?.name ?? '',
      materials: part.materials.map((m) => {
        const f = ctx.filaments.find((x) => x.id === m.filamentId)
        return {
          label: f ? filamentLabel(f) : 'Filamento removido',
          grams: m.grams,
          pricePerKgCents: f ? pricePerKgCents(f.pricePaidCents, f.spoolWeightG) : 0,
        }
      }),
    })),
    energyCentsPerKwh: ctx.settings.energyCentsPerKwh,
    laborCentsPerHour: ctx.settings.laborCentsPerHour,
    failureRatePct: p.overrides.failureRatePct ?? ctx.settings.failureRatePct,
    marginPct: p.overrides.marginPct ?? ctx.settings.marginPct,
  }
}

// Devolve null se precisa congelar e não dá para calcular o snapshot (status não muda).
export function setProjectStatus(p: Project, status: ProjectStatus, ctx: QuoteContext): Project | null {
  let snapshot: ProjectSnapshot | null = null
  if (FROZEN_PROJECT_STATUSES.includes(status)) {
    if (p.snapshot) snapshot = p.snapshot
    else {
      const breakdown = calculate(p, ctx)
      if (!breakdown) return null
      snapshot = makeProjectSnapshot(p, ctx, breakdown)
    }
  }
  return { ...p, status, snapshot }
}

export function partFromParsed(part: Part, parsed: ParsedSlice, ctx: QuoteContext): Part {
  const item = { ...emptyItem(ctx), printerId: part.printerId, materials: part.materials, hoursText: part.printHours > 0 ? formatHours(part.printHours) : '' }
  const next = applyParsedSlice({ ...emptyForm(ctx), items: [item] }, item.id, parsed, ctx).form.items[0]
  return {
    ...part,
    printerId: next.printerId,
    printHours: parsed.hours ?? part.printHours,
    materials: next.materials,
  }
}

/** Unidades boas já impressas da peça: "impressa" vale todas; senão o contador, limitado a 0..quantidade. */
export function unitsPrinted(part: Part): number {
  const qty = Math.max(0, part.quantity)
  if (part.status === 'printed') return qty
  const n = Math.round(part.printedCount ?? 0)
  return Number.isFinite(n) ? Math.min(qty, Math.max(0, n)) : 0
}

/** Progresso do projeto em unidades (8 de 20 impressas), não em linhas de peça. */
export function progress(p: Project): { printed: number; total: number } {
  return p.parts.reduce(
    (acc, part) => ({ printed: acc.printed + unitsPrinted(part), total: acc.total + Math.max(0, part.quantity) }),
    { printed: 0, total: 0 },
  )
}

/** Troca o status mantendo o contador coerente: "impressa" = todas; "a imprimir" zera; os outros ficam abaixo do total. */
export function withPartStatus(part: Part, status: PartStatus): Part {
  if (status === part.status) return part
  if (status === 'printed') return { ...part, status, printedCount: part.quantity }
  if (status === 'todo') return { ...part, status, printedCount: 0 }
  return { ...part, status, printedCount: Math.min(unitsPrinted(part), Math.max(0, part.quantity - 1)) }
}

/**
 * Grava quantas unidades foram impressas (abaixo do total). Chegar ao total é "impressa" e passa por `withPartStatus`
 * (quem chama decide a baixa do estoque). Começar a contar tira de "a imprimir"/"falhou" para "imprimindo".
 */
export function withUnitsPrinted(part: Part, count: number): Part {
  const qty = Math.max(0, part.quantity)
  const n = Math.min(qty, Math.max(0, Math.round(Number.isFinite(count) ? count : 0)))
  if (n >= qty && qty > 0) return withPartStatus(part, 'printed')
  const status: PartStatus = part.status === 'printed' || ((part.status === 'todo' || part.status === 'failed') && n > 0) ? (n > 0 ? 'printing' : 'todo') : part.status
  return { ...part, status, printedCount: n }
}

export const partGrams = (part: Part): number => part.materials.reduce((sum, m) => sum + m.grams, 0)

export const partWasteCents = (part: Part): number => (part.waste ?? []).reduce((sum, w) => sum + w.cents, 0)
export const partWasteGrams = (part: Part): number => (part.waste ?? []).reduce((sum, w) => sum + w.grams, 0)

/** Registra (ou regrava) a perda de uma impressão na peça; mesmo `historyId` substitui, nunca soma duas vezes. */
export function withWaste(part: Part, waste: PartWaste): Part {
  return { ...part, waste: [...(part.waste ?? []).filter((w) => w.historyId !== waste.historyId), waste] }
}
