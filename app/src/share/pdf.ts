import { jsPDF } from 'jspdf'
import { formatBRL } from '../domain/money'
import type { ShareInfo } from './whatsapp'

export type PdfData = Omit<ShareInfo, 'pdfUrl'> & { headerContact: string; createdAt: string }

// Paleta "Placa PEI"
const GRAFITE = '#20262C'
const CHAPA = '#EEF0EC'
const DOURADO = '#E0B04F'
const DOURADO_ESCURO = '#B8862B'
const MESA = '#9C7428'
const CINZA = '#59616A'
const CINZA_CLARO = '#A9B1B8'
const FILETE = '#C9CEC8'

const W = 210
const MX = 20

function addDays(iso: string, days: number): Date {
  const d = new Date(iso)
  d.setDate(d.getDate() + days)
  return d
}

export function generateQuotePdf(d: PdfData): Blob {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const fill = (c: string) => doc.setFillColor(c)
  const ink = (c: string) => doc.setTextColor(c)

  // Faixa de cabeçalho com a marca de camadas
  fill(GRAFITE)
  doc.rect(0, 0, W, 38, 'F')
  const mx = MX
  const my = 11
  fill(DOURADO)
  doc.rect(mx + 3, my, 12, 3, 'F')
  fill('#E8EBE6')
  doc.rect(mx + 1.5, my + 4.5, 15, 3, 'F')
  fill(CINZA_CLARO)
  doc.rect(mx + 2.5, my + 9, 13, 3, 'F')
  fill(MESA)
  doc.rect(mx, my + 13.5, 18, 2, 'F')

  const tx = mx + 25
  ink(CHAPA)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(18)
  doc.text(d.headerName, tx, d.headerContact ? 20.5 : 24)
  if (d.headerContact) {
    ink(CINZA_CLARO)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(10)
    doc.text(d.headerContact, tx, 27)
  }

  // Título e datas
  ink(GRAFITE)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(28)
  doc.text('Orçamento', MX, 62)
  ink(CINZA)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10.5)
  const created = new Date(d.createdAt).toLocaleDateString('pt-BR')
  const until = addDays(d.createdAt, d.validityDays).toLocaleDateString('pt-BR')
  doc.text(`${created}  ·  Válido até ${until}`, MX, 70)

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
  doc.setDrawColor(FILETE)
  doc.setLineWidth(0.2)
  doc.line(MX, y, W - MX, y)
  for (const [label, value] of rows) {
    const wrapped = doc.splitTextToSize(value, 115) as string[]
    const h = 6 + 5.5 * wrapped.length
    const base = y + 8
    ink(CINZA)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(10.5)
    doc.text(label, MX, base)
    ink(GRAFITE)
    doc.setFontSize(11.5)
    doc.text(wrapped, MX + 40, base)
    y += h + 3
    doc.line(MX, y, W - MX, y)
  }

  // Tabela de itens (2 ou mais)
  if (multi) {
    const money = (c: number) => formatBRL(c).replace(/ /g, ' ')
    const qtyX = 118
    const unitX = 150
    const subX = W - MX
    ink(CINZA)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(10)
    doc.text('Item', MX, y + 8)
    doc.text('Qtd.', qtyX, y + 8, { align: 'right' })
    doc.text('Unitário', unitX, y + 8, { align: 'right' })
    doc.text('Subtotal', subX, y + 8, { align: 'right' })
    y += 11
    doc.line(MX, y, W - MX, y)
    for (const it of d.items) {
      const wrapped = doc.splitTextToSize(it.name, 82) as string[]
      const h = 4 + 5.2 * wrapped.length
      if (y + h > 232) {
        doc.addPage()
        y = 20
        doc.setDrawColor(FILETE)
        doc.line(MX, y, W - MX, y)
      }
      const base = y + 7
      ink(GRAFITE)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(11)
      doc.text(wrapped, MX, base)
      doc.text(String(it.quantity), qtyX, base, { align: 'right' })
      doc.text(money(it.unitPriceCents), unitX, base, { align: 'right' })
      doc.setFont('helvetica', 'bold')
      doc.text(money(it.subtotalCents), subX, base, { align: 'right' })
      y += h + 3
      doc.line(MX, y, W - MX, y)
    }
  }

  // Total em destaque
  y += 14
  fill(GRAFITE)
  doc.rect(MX, y, W - 2 * MX, 28, 'F')
  ink(CINZA_CLARO)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(12)
  doc.text('Total', MX + 8, y + 16.5)
  ink(CHAPA)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(26)
  doc.text(formatBRL(d.finalPriceCents).replace(/ /g, ' '), W - MX - 8, y + 18, { align: 'right' })
  fill(DOURADO_ESCURO)
  doc.rect(MX, y + 28, W - 2 * MX, 0.8, 'F')

  // Rodapé
  ink(CINZA)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setDrawColor(FILETE)
  doc.line(MX, 276, W - MX, 276)
  doc.text(d.headerName, MX, 282)
  doc.text(`Orçamento válido por ${d.validityDays} dias.`, W - MX, 282, { align: 'right' })

  return doc.output('blob')
}
