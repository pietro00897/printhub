import type { PdfCanvas } from '../pdfCanvas'
import { wrapText } from '../pdfCanvas'
import { cardHeight, drawCard, drawClearHeader, drawRows, ensureSpace, infoRows } from './blocks'
import { COLORS, drawFooter, money, MX, PAGE_W, type PdfData } from './shared'

const W = PAGE_W - 2 * MX
const IMG_H = 90
const NAME = { size: 13, bold: true, color: COLORS.grafite }

/** Vitrine: imagem grande no topo de cada item, texto embaixo. */
export function layoutVitrine(doc: PdfCanvas, d: PdfData): void {
  let y = drawRows(doc, infoRows(d), drawClearHeader(doc, d)) + 8
  for (const it of d.items) {
    if (!it.imageDataUrl) {
      y = ensureSpace(doc, d, y, cardHeight(doc, it))
      y += drawCard(doc, it, y)
      continue
    }
    const lines = wrapText(it.name, W, (t) => doc.textWidth(t, NAME))
    const h = IMG_H + 4 + lines.length * 5.5 + 7 + 6
    y = ensureSpace(doc, d, y, h)
    doc.rect(MX, y, W, IMG_H, COLORS.chapa)
    doc.image(it.imageDataUrl, MX, y, W, IMG_H)
    let base = y + IMG_H + 7
    doc.text(lines.join('\n'), MX, base, NAME)
    base += (lines.length - 1) * 5.5 + 6
    doc.text(`${it.quantity} × ${money(it.unitPriceCents)} · subtotal ${money(it.subtotalCents)}`, MX, base, { size: 10.5, color: COLORS.cinza })
    y += h
    doc.line(MX, y - 3, PAGE_W - MX, y - 3, COLORS.filete)
    y += 3
  }
  y += 6
  y = ensureSpace(doc, d, y, 22)
  doc.line(MX, y, PAGE_W - MX, y, COLORS.grafite, 0.4)
  doc.text('Total', MX, y + 12, { size: 12, color: COLORS.cinza })
  doc.text(money(d.finalPriceCents), PAGE_W - MX, y + 13, { size: 20, bold: true, color: COLORS.grafite, align: 'right' })
  drawFooter(doc, d)
}
