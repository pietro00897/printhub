import type { PdfCanvas } from '../pdfCanvas'
import { drawCards, drawClearHeader, drawRows, ensureSpace, infoRows } from './blocks'
import { COLORS, drawFooter, money, MX, PAGE_W, type PdfData } from './shared'

/** Claro (com imagens): sem faixas escuras, cards e total grande à direita. */
export function layoutClaro(doc: PdfCanvas, d: PdfData): void {
  let y = drawRows(doc, infoRows(d), drawClearHeader(doc, d)) + 6
  y = drawCards(doc, d, y, 10 + 26) + 10
  y = ensureSpace(doc, d, y, 26)
  doc.line(MX, y, PAGE_W - MX, y, COLORS.grafite, 0.4)
  doc.text('Total', MX, y + 14, { size: 12, color: COLORS.cinza })
  doc.text(money(d.finalPriceCents), PAGE_W - MX, y + 15, { size: 20, bold: true, color: COLORS.grafite, align: 'right' })
  drawFooter(doc, d)
}
