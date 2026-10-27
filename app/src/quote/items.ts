import { newId } from '../domain/ids'
import type { ItemImage, PdfStyle, Quote, QuoteItem } from '../domain/types'

export function newQuoteItem(printerId: string, filamentId: string): QuoteItem {
  return { id: newId(), name: '', printerId, printHours: 0, laborHours: 0, quantity: 1, materials: [{ filamentId, grams: 0 }], unitPriceCents: null }
}

/** Orçamentos gravados antes dos itens viram um orçamento de 1 item, sem mudar o valor. */
export function normalizeQuote(q: Quote): Quote & { items: QuoteItem[] } {
  if (q.items && q.items.length) return q as Quote & { items: QuoteItem[] }
  const quantity = Math.max(1, q.quantity ?? 1)
  const item: QuoteItem = {
    id: `${q.id}-item-1`,
    name: q.description ?? '',
    printerId: q.printerId ?? '',
    printHours: q.printHours ?? 0,
    laborHours: q.laborHours ?? 0,
    quantity,
    materials: q.materials ?? [],
    unitPriceCents: q.finalPriceCents != null ? Math.round(q.finalPriceCents / quantity) : null,
  }
  return { ...q, items: [item] }
}

export const itemDisplayName = (item: Pick<QuoteItem, 'name'>, index: number, fallback = '') =>
  item.name.trim() || fallback || `Item ${index + 1}`

export function quoteTitle(q: Pick<Quote, 'description'> & { items: Pick<QuoteItem, 'name'>[] }): string {
  if (q.description.trim()) return q.description.trim()
  const first = q.items[0]?.name.trim() ?? ''
  if (!first) return ''
  const rest = q.items.length - 1
  if (rest === 0) return first
  return `${first} e mais ${rest} ${rest === 1 ? 'item' : 'itens'}`
}

type WithImage = { image?: ItemImage | null }

export const hasImages = (items: WithImage[]): boolean => items.some((it) => !!it.image)

/** `showImages` explícito vale, mas sem nenhuma imagem não há o que mostrar. */
export const showImagesOf = (q: { showImages?: boolean | null; items: WithImage[] }): boolean => {
  const any = hasImages(q.items)
  return any && (q.showImages ?? any)
}

/** Sem imagem visível o PDF é sempre o layout Placa; senão vale o estilo do orçamento, depois o das Config. */
export function effectivePdfStyle(
  q: { pdfStyle?: PdfStyle | null; showImages?: boolean | null; items: WithImage[] },
  settings: { pdfStyle?: PdfStyle },
): PdfStyle {
  if (!showImagesOf(q)) return 'placa'
  return q.pdfStyle ?? settings.pdfStyle ?? 'placa'
}

export const DEFAULT_ITEM_COLOR = '#B8862B'

/** Cor do 1º filamento do item, usada ao gerar a imagem a partir do modelo 3D. */
export const itemColorHex = (item: { materials: { filamentId: string }[] }, ctx: { filaments: { id: string; colorHex: string }[] }): string =>
  ctx.filaments.find((f) => f.id === item.materials[0]?.filamentId)?.colorHex ?? DEFAULT_ITEM_COLOR
