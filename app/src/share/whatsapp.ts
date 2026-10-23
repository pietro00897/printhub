import { formatBRL } from '../domain/money'

export interface ShareItem {
  name: string
  quantity: number
  unitPriceCents: number
  subtotalCents: number
}

export interface ShareInfo {
  headerName: string
  customer: string
  description: string
  items: ShareItem[] // pelo menos 1
  finalPriceCents: number
  validityDays: number
  pdfUrl: string | null
}

export function buildWhatsAppText(i: ShareInfo): string {
  const lines = [i.customer ? `Olá, ${i.customer}!` : 'Olá!', `Segue o orçamento de ${i.headerName}:`, '']
  if (i.items.length > 1) {
    for (const it of i.items) lines.push(`• ${it.quantity}× ${it.name}: ${formatBRL(it.subtotalCents)}`)
    lines.push(`• Total: ${formatBRL(i.finalPriceCents)}`)
  } else {
    const first = i.items[0]
    lines.push(
      `• ${i.description || first?.name || 'Peça impressa em 3D'}`,
      `• Quantidade: ${first?.quantity ?? 1}`,
      `• Valor total: ${formatBRL(i.finalPriceCents)}`,
    )
  }
  lines.push(`• Validade: ${i.validityDays} dias`)
  if (i.pdfUrl) lines.push('', `Orçamento completo: ${i.pdfUrl}`)
  return lines.join('\n')
}

export function whatsappUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`
}
