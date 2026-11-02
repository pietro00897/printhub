import type { PdfCanvas } from '../pdfCanvas'
import { wrapText } from '../pdfCanvas'
import { COLORS, drawFooter, money, MX, PAGE_W, type PdfData, type PdfItem, validUntil } from './shared'

/** Limite inferior do conteúdo; o rodapé começa em 276. */
export const PAGE_BOTTOM = 262
export const PAGE_TOP = 20
/** Limite da faixa do total (o filete do rodapé está em 276): a faixa pode descer além de PAGE_BOTTOM. */
export const TOTAL_BOTTOM = 271

/** Há imagens a desenhar? Senão todo estilo cai na tabela do Placa. */
export function hasItemImages(d: PdfData): boolean {
  return d.showImages && d.items.some((i) => i.imageDataUrl)
}

/** Linhas de dados dos estilos com imagens: cliente e pedido, quando existem. */
export function infoRows(d: PdfData): [string, string][] {
  const rows: [string, string][] = []
  if (d.customer) rows.push(['Cliente', d.customer])
  if (d.description) rows.push(['Pedido', d.description])
  return rows
}

/** Grade de dados com filetes; devolve o novo y. */
export function drawRows(doc: PdfCanvas, rows: [string, string][], y: number): number {
  doc.line(MX, y, PAGE_W - MX, y, COLORS.filete)
  const valueOpts = { size: 11.5, color: COLORS.grafite }
  for (const [label, value] of rows) {
    const wrapped = wrapText(value, 115, (t) => doc.textWidth(t, valueOpts))
    const h = 6 + 5.5 * wrapped.length
    const base = y + 8
    doc.text(label, MX, base, { size: 10.5, color: COLORS.cinza })
    doc.text(wrapped.join('\n'), MX + 40, base, valueOpts)
    y += h + 3
    doc.line(MX, y, PAGE_W - MX, y, COLORS.filete)
  }
  return y
}

/** Fecha a página (rodapé) e abre a seguinte; devolve o y inicial. */
export function nextPage(doc: PdfCanvas, d: PdfData): number {
  drawFooter(doc, d)
  doc.newPage()
  return PAGE_TOP
}

/**
 * Como ensureSpace, para o último item: `tail` é o espaço do total que o segue.
 * Se item + total não couberem, o item vai junto com o total para a página nova
 * (a menos que já seja o primeiro da página).
 */
export function ensureSpaceKeep(doc: PdfCanvas, d: PdfData, y: number, h: number, tail: number, bottom = PAGE_BOTTOM): number {
  if (y > PAGE_TOP && y + h + tail > bottom) return nextPage(doc, d)
  return ensureSpace(doc, d, y, h)
}

/** Se o bloco de altura h não couber, vai para a página seguinte. */
export function ensureSpace(doc: PdfCanvas, d: PdfData, y: number, h: number, bottom = PAGE_BOTTOM): number {
  return y + h > bottom ? nextPage(doc, d) : y
}

const NAME_OPTS = { size: 12, bold: true, color: COLORS.grafite }
const CARD_IMG = 50
const CARD_TEXT_X = MX + CARD_IMG + 6
const CARD_LINE = 6

function cardNameLines(doc: PdfCanvas, name: string, x: number): string[] {
  return wrapText(name, PAGE_W - MX - x, (t) => doc.textWidth(t, NAME_OPTS))
}

/** Altura do card do item (o filete fica na base). */
export function cardHeight(doc: PdfCanvas, it: PdfItem): number {
  if (it.imageDataUrl) return 56
  const lines = cardNameLines(doc, it.name, MX)
  return Math.max(26, 6 + lines.length * 5 + 3 * CARD_LINE + 4)
}

/** Card: imagem à esquerda (se houver), nome, quantidade, unitário, subtotal e filete. Devolve a altura. */
export function drawCard(doc: PdfCanvas, it: PdfItem, y: number): number {
  const h = cardHeight(doc, it)
  const img = it.imageDataUrl
  if (img) {
    doc.rect(MX, y + 3, CARD_IMG, CARD_IMG, COLORS.chapa)
    doc.image(img, MX, y + 3, CARD_IMG, CARD_IMG)
  }
  const x = img ? CARD_TEXT_X : MX
  const lines = cardNameLines(doc, it.name, x)
  let base = y + 9
  doc.text(lines.join('\n'), x, base, NAME_OPTS)
  base += (lines.length - 1) * 5 + 7
  const small = { size: 10.5, color: COLORS.cinza }
  doc.text(`Quantidade ${it.quantity}`, x, base, small)
  doc.text(`Unitário ${money(it.unitPriceCents)}`, x, base + CARD_LINE, small)
  doc.text(`Subtotal ${money(it.subtotalCents)}`, x, base + 2 * CARD_LINE + 1, { size: 11.5, bold: true, color: COLORS.grafite })
  doc.line(MX, y + h, PAGE_W - MX, y + h, COLORS.filete)
  return h
}

/** Cards de todos os itens com paginação; `tail` = espaço que o total exige após o último. Devolve o y final. */
export function drawCards(doc: PdfCanvas, d: PdfData, y: number, tail = 0, bottom = PAGE_BOTTOM): number {
  const last = d.items.length - 1
  for (const [i, it] of d.items.entries()) {
    y = i === last ? ensureSpaceKeep(doc, d, y, cardHeight(doc, it), tail, bottom) : ensureSpace(doc, d, y, cardHeight(doc, it))
    y += drawCard(doc, it, y)
  }
  return y
}

/** Faixa do total (grafite com filete dourado); `compact` = mais baixa. Devolve a altura com o filete. */
export function drawTotalBand(doc: PdfCanvas, d: PdfData, y: number, compact = false): number {
  const h = compact ? 20 : 28
  doc.rect(MX, y, PAGE_W - 2 * MX, h, COLORS.grafite)
  doc.text('Total', MX + 8, y + (compact ? 12 : 16.5), { size: compact ? 11 : 12, color: COLORS.cinzaClaro })
  doc.text(money(d.finalPriceCents), PAGE_W - MX - 8, y + (compact ? 13.5 : 18), { size: compact ? 20 : 26, bold: true, color: COLORS.chapa, align: 'right' })
  doc.rect(MX, y + h, PAGE_W - 2 * MX, 0.8, COLORS.douradoEscuro)
  return h + 0.8
}

/** Título "Orçamento" + datas. */
export function drawTitle(doc: PdfCanvas, d: PdfData, y: number, size = 28): void {
  doc.text('Orçamento', MX, y, { size, bold: true, color: COLORS.grafite })
  const created = new Date(d.createdAt).toLocaleDateString('pt-BR')
  doc.text(`${created}  ·  Válido até ${validUntil(d.createdAt, d.validityDays)}`, MX, y + 8, { size: 10.5, color: COLORS.cinza })
}

/** Cabeçalho claro (Claro e Vitrine). Devolve o y onde começa a grade. */
export function drawClearHeader(doc: PdfCanvas, d: PdfData): number {
  doc.text(d.headerName, MX, d.headerContact ? 24 : 27, { size: 18, bold: true, color: COLORS.grafite })
  if (d.headerContact) doc.text(d.headerContact, MX, 31, { size: 10, color: COLORS.cinza })
  doc.line(MX, 36, PAGE_W - MX, 36, COLORS.dourado, 0.6)
  drawTitle(doc, d, 54, 24)
  return 70
}
