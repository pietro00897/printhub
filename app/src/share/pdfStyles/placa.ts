import type { PdfCanvas } from '../pdfCanvas'
import { wrapText } from '../pdfCanvas'
import { drawCards, drawRows, drawTitle, drawTotalBand, ensureSpace, hasItemImages, infoRows, TOTAL_BOTTOM } from './blocks'
import { COLORS, drawFooter, drawLayersMark, money, MX, PAGE_W, type PdfData } from './shared'

const C = COLORS
const W = PAGE_W

function drawHeader(doc: PdfCanvas, d: PdfData): void {
  // Faixa de cabeçalho com a marca de camadas
  doc.rect(0, 0, W, 38, C.grafite)
  drawLayersMark(doc, MX, 11, 1)
  const tx = MX + 25
  doc.text(d.headerName, tx, d.headerContact ? 20.5 : 24, { size: 18, bold: true, color: C.chapa })
  if (d.headerContact) doc.text(d.headerContact, tx, 27, { size: 10, color: C.cinzaClaro })
  drawTitle(doc, d, 62)
}

/** Placa com imagens: um card por item. */
function layoutPlacaCards(doc: PdfCanvas, d: PdfData): void {
  drawHeader(doc, d)
  // a faixa (28,8 mm) termina antes do rodapé: usa TOTAL_BOTTOM em vez do limite dos itens
  let y = drawCards(doc, d, drawRows(doc, infoRows(d), 82) + 6, 10 + 29, TOTAL_BOTTOM) + 10
  y = ensureSpace(doc, d, y, 29, TOTAL_BOTTOM)
  drawTotalBand(doc, d, y)
  drawFooter(doc, d)
}

export function layoutPlaca(doc: PdfCanvas, d: PdfData): void {
  if (hasItemImages(d)) return layoutPlacaCards(doc, d)
  drawHeader(doc, d)

  // Grade de dados
  const rows: [string, string][] = []
  if (d.customer) rows.push(['Cliente', d.customer])
  const multi = d.items.length > 1
  if (multi) {
    if (d.description) rows.push(['Pedido', d.description])
  } else {
    rows.push(['Descrição', d.description || d.items[0]?.name || 'Peça impressa em 3D'])
    rows.push(['Quantidade', String(d.items[0]?.quantity ?? 1)])
  }

  let y = 82
  const rule = () => doc.line(MX, y, W - MX, y, C.filete)
  rule()
  const valueOpts = { size: 11.5, color: C.grafite }
  for (const [label, value] of rows) {
    const wrapped = wrapText(value, 115, (t) => doc.textWidth(t, valueOpts))
    const h = 6 + 5.5 * wrapped.length
    const base = y + 8
    doc.text(label, MX, base, { size: 10.5, color: C.cinza })
    doc.text(wrapped.join('\n'), MX + 40, base, valueOpts)
    y += h + 3
    rule()
  }

  // Tabela de itens (2 ou mais)
  if (multi) {
    const qtyX = 118
    const unitX = 150
    const subX = W - MX
    const head = { size: 10, color: C.cinza }
    doc.text('Item', MX, y + 8, head)
    doc.text('Qtd.', qtyX, y + 8, { ...head, align: 'right' })
    doc.text('Unitário', unitX, y + 8, { ...head, align: 'right' })
    doc.text('Subtotal', subX, y + 8, { ...head, align: 'right' })
    y += 11
    rule()
    const cell = { size: 11, color: C.grafite }
    for (const it of d.items) {
      const wrapped = wrapText(it.name, 82, (t) => doc.textWidth(t, cell))
      const h = 4 + 5.2 * wrapped.length
      if (y + h > 232) {
        drawFooter(doc, d)
        doc.newPage()
        y = 20
        rule()
      }
      const base = y + 7
      doc.text(wrapped.join('\n'), MX, base, cell)
      doc.text(String(it.quantity), qtyX, base, { ...cell, align: 'right' })
      doc.text(money(it.unitPriceCents), unitX, base, { ...cell, align: 'right' })
      doc.text(money(it.subtotalCents), subX, base, { ...cell, bold: true, align: 'right' })
      y += h + 3
      rule()
    }
  }

  // Total em destaque
  y += 14
  drawTotalBand(doc, d, y)

  drawFooter(doc, d)
}
