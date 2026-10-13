import { jsPDF } from 'jspdf'
import { formatBRL } from '../domain/money'
import type { ShareInfo } from './whatsapp'

export type PdfData = Omit<ShareInfo, 'pdfUrl'> & { headerContact: string; createdAt: string }

export function generateQuotePdf(d: PdfData): Blob {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  doc.setFontSize(18)
  doc.text(d.headerName, 20, 20)
  doc.setFontSize(10)
  if (d.headerContact) doc.text(d.headerContact, 20, 27)
  doc.setFontSize(14)
  doc.text('Orçamento', 20, 42)
  doc.setFontSize(11)

  const rows: [string, string][] = [
    ['Cliente', d.customer || '—'],
    ['Descrição', d.description || 'Peça impressa em 3D'],
    ['Quantidade', String(d.quantity)],
    ['Data', new Date(d.createdAt).toLocaleDateString('pt-BR')],
    ['Validade', `${d.validityDays} dias`],
  ]
  let y = 52
  for (const [label, value] of rows) {
    doc.text(`${label}:`, 20, y)
    const wrapped = doc.splitTextToSize(value, 120) as string[]
    doc.text(wrapped, 60, y)
    y += 7 * Math.max(1, wrapped.length)
  }

  doc.setFontSize(16)
  doc.text(`Total: ${formatBRL(d.finalPriceCents).replace(/\u00A0/g, ' ')}`, 20, y + 6)
  return doc.output('blob')
}
