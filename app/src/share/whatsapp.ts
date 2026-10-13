import { formatBRL } from '../domain/money'

export interface ShareInfo {
  headerName: string
  customer: string
  description: string
  quantity: number
  finalPriceCents: number
  validityDays: number
  pdfUrl: string | null
}

export function buildWhatsAppText(i: ShareInfo): string {
  const lines = [
    i.customer ? `Olá, ${i.customer}!` : 'Olá!',
    `Segue o orçamento de ${i.headerName}:`,
    '',
    `• ${i.description || 'Peça impressa em 3D'}`,
    `• Quantidade: ${i.quantity}`,
    `• Valor total: ${formatBRL(i.finalPriceCents)}`,
    `• Validade: ${i.validityDays} dias`,
  ]
  if (i.pdfUrl) lines.push('', `Orçamento completo: ${i.pdfUrl}`)
  return lines.join('\n')
}

export function whatsappUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`
}
