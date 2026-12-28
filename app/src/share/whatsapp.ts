import { formatBRL } from '../domain/money'
import { unitPriceText } from '../quote/unitText'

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

/** "R$ 10,00 cada" a partir do subtotal (o que o cliente paga), só com 2 ou mais unidades. */
const eachText = (subtotalCents: number, quantity: number, before = '', after = '') =>
  quantity > 1 ? `${before}${unitPriceText(subtotalCents, quantity)} cada${after}` : ''

export function buildWhatsAppText(i: ShareInfo): string {
  const lines = [i.customer ? `Olá, ${i.customer}!` : 'Olá!', `Segue o orçamento de ${i.headerName}:`, '']
  if (i.items.length > 1) {
    for (const it of i.items) lines.push(`• ${it.quantity}× ${it.name}: ${formatBRL(it.subtotalCents)}${eachText(it.subtotalCents, it.quantity, ' (', ')')}`)
    lines.push(`• Total: ${formatBRL(i.finalPriceCents)}`)
  } else {
    const first = i.items[0]
    const quantity = first?.quantity ?? 1
    lines.push(
      `• ${i.description || first?.name || 'Peça impressa em 3D'}`,
      `• Quantidade: ${quantity}${eachText(i.finalPriceCents, quantity, ' (', ')')}`,
      `• Valor total: ${formatBRL(i.finalPriceCents)}`,
    )
  }
  lines.push(`• Validade: ${i.validityDays} dias`)
  if (i.pdfUrl) lines.push('', `Orçamento completo: ${i.pdfUrl}`)
  return lines.join('\n')
}

/** Com `phone` (só dígitos com o código do país, ver whatsappNumber) abre direto a conversa com o cliente. */
export function whatsappUrl(text: string, phone?: string | null): string {
  const to = phone && /^\d{8,15}$/.test(phone) ? phone : ''
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`
}
