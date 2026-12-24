import { formatHours, parseHoursInput } from '../domain/duration'
import { emptyItem, type ItemForm, type QuoteContext, type QuoteForm } from './form'
import type { ImportRow } from './importFiles'
import { defaultPrinterId } from './lastDefaults'

export type ImportMode = 'separate' | 'single'

const isValid = (r: ImportRow) => r.kind !== 'error'
const hoursText = (h: number) => (h > 0 ? formatHours(h) : '')

/** `printerId`: impressora dos itens criados (a do item de origem da importação); ausente, a 1ª. */
export function rowsToItems(rows: ImportRow[], mode: ImportMode, name: string, ctx: QuoteContext, printerId?: string): ItemForm[] {
  const blank = () => ({ ...emptyItem(ctx), ...(printerId ? { printerId } : {}) })
  const valid = rows.filter(isValid)
  if (!valid.length) return []
  if (mode === 'separate' || valid.length === 1) {
    return valid.map((r) => ({
      ...blank(),
      id: r.id, // a Tarefa 6 depende disto: o fatiamento da linha segue para o item
      name: r.name,
      hoursText: hoursText(r.hours),
      quantity: r.quantity,
      materials: r.materials.map((m) => ({ ...m })),
      estimated: r.estimated,
    }))
  }
  const grams = new Map<string, number>()
  let hours = 0
  for (const r of valid) {
    hours += r.hours * r.quantity
    for (const m of r.materials) grams.set(m.filamentId, (grams.get(m.filamentId) ?? 0) + m.grams * r.quantity)
  }
  return [{
    ...blank(),
    name: name.trim() || valid[0].name,
    hoursText: hoursText(hours),
    quantity: 1,
    materials: [...grams].map(([filamentId, g]) => ({ filamentId, grams: g })),
    estimated: valid.some((r) => r.estimated),
  }]
}

/** Vazio de verdade: sem nome, horas, gramas e imagem, e o resto no padrão (nada que a pessoa já preencheu). */
const isBlankItem = (it: ItemForm, ctx: QuoteContext, originPrinterId?: string) =>
  !it.name.trim() &&
  !parseHoursInput(it.hoursText) &&
  it.materials.every((m) => m.grams <= 0) &&
  !it.image &&
  (it.printerId === (ctx.printers[0]?.id ?? '') || it.printerId === defaultPrinterId(ctx.printers) || it.printerId === originPrinterId) &&
  !it.laborHours &&
  it.unitPriceCents === null &&
  it.quantity === 1

export function applyImport(
  form: QuoteForm,
  rows: ImportRow[],
  mode: ImportMode,
  name: string,
  ctx: QuoteContext,
  printerId?: string,
): { form: QuoteForm; firstItemId: string | null } {
  const created = rowsToItems(rows, mode, name, ctx, printerId)
  if (!created.length) return { form, firstItemId: null }
  const firstItemId = created[0].id
  if (form.items.length === 1 && isBlankItem(form.items[0], ctx, printerId)) {
    const description = !form.description.trim() && created.length === 1 ? created[0].name : form.description
    return { form: { ...form, description, items: created }, firstItemId }
  }
  // Mesma regra de "Adicionar item": a descrição vira o nome do primeiro bloco.
  const items =
    form.items.length === 1 && !form.items[0].name.trim() && form.description.trim()
      ? [{ ...form.items[0], name: form.description }]
      : form.items
  return { form: { ...form, items: [...items, ...created] }, firstItemId }
}
