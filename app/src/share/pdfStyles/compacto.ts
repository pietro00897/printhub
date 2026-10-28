import type { PdfCanvas } from '../pdfCanvas'
import { wrapText } from '../pdfCanvas'
import { drawRows, drawTitle, drawTotalBand, ensureSpace, ensureSpaceKeep, infoRows } from './blocks'
import { COLORS, drawFooter, drawLayersMark, money, MX, PAGE_W, type PdfData } from './shared'

const ROW_H = 18
const QTY_X = 118
const UNIT_X = 150
const SUB_X = PAGE_W - MX
const NAME_X = MX + 19
const CELL = { size: 10.5, color: COLORS.grafite }

function drawTableHead(doc: PdfCanvas, y: number): number {
  const head = { size: 9.5, color: COLORS.cinza }
  doc.text('Item', NAME_X, y + 7, head)
  doc.text('Qtd.', QTY_X, y + 7, { ...head, align: 'right' })
  doc.text('Unitário', UNIT_X, y + 7, { ...head, align: 'right' })
  doc.text('Subtotal', SUB_X, y + 7, { ...head, align: 'right' })
  doc.line(MX, y + 10, PAGE_W - MX, y + 10, COLORS.filete)
  return y + 10
}

/** Compacto: cabeçalho fino e uma tabela única com miniaturas. */
export function layoutCompacto(doc: PdfCanvas, d: PdfData): void {
  doc.rect(0, 0, PAGE_W, 22, COLORS.grafite)
  drawLayersMark(doc, MX, 3.5, 0.9)
  const tx = MX + 22
  doc.text(d.headerName, tx, d.headerContact ? 11.5 : 14, { size: 15, bold: true, color: COLORS.chapa })
  if (d.headerContact) doc.text(d.headerContact, tx, 17.5, { size: 9, color: COLORS.cinzaClaro })

  drawTitle(doc, d, 36, 18)
  let y = drawRows(doc, infoRows(d), 50)
  y = drawTableHead(doc, y)

  const last = d.items.length - 1
  for (const [i, it] of d.items.entries()) {
    const lines = wrapText(it.name, QTY_X - 8 - NAME_X, (t) => doc.textWidth(t, CELL))
    const h = Math.max(ROW_H, lines.length * 5 + 8)
    const moved = i === last ? ensureSpaceKeep(doc, d, y, h, 8 + 21) : ensureSpace(doc, d, y, h)
    if (moved !== y) y = drawTableHead(doc, moved)
    if (it.imageDataUrl) {
      doc.rect(MX, y + 1.5, 15, 15, COLORS.chapa)
      doc.image(it.imageDataUrl, MX, y + 1.5, 15, 15)
    }
    const base = y + h / 2 - ((lines.length - 1) * 5) / 2 + 1.5
    doc.text(lines.join('\n'), NAME_X, base, CELL)
    doc.text(String(it.quantity), QTY_X, y + h / 2 + 1.5, { ...CELL, align: 'right' })
    doc.text(money(it.unitPriceCents), UNIT_X, y + h / 2 + 1.5, { ...CELL, align: 'right' })
    doc.text(money(it.subtotalCents), SUB_X, y + h / 2 + 1.5, { ...CELL, bold: true, align: 'right' })
    y += h
    doc.line(MX, y, PAGE_W - MX, y, COLORS.filete)
  }

  y += 8
  const moved = ensureSpace(doc, d, y, 21)
  drawTotalBand(doc, d, moved, true)
  drawFooter(doc, d)
}

