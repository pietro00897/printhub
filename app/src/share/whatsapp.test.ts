import { expect, test } from 'vitest'
import { buildWhatsAppText, whatsappUrl } from './whatsapp'

const info = { headerName: 'PrintHub 3D', customer: 'Ana', description: 'Vaso geométrico', quantity: 2, finalPriceCents: 8990, validityDays: 7, pdfUrl: null }

test('texto sem link', () => {
  expect(buildWhatsAppText(info).replace(/\u00A0/g, ' ')).toBe(
    ['Olá, Ana!', 'Segue o orçamento de PrintHub 3D:', '', '• Vaso geométrico', '• Quantidade: 2', '• Valor total: R$ 89,90', '• Validade: 7 dias'].join('\n'),
  )
})

test('texto com link do PDF e cliente vazio', () => {
  const text = buildWhatsAppText({ ...info, customer: '', description: '', pdfUrl: 'https://x/q.pdf' })
  expect(text.startsWith('Olá!')).toBe(true)
  expect(text).toContain('• Peça impressa em 3D')
  expect(text.endsWith('Orçamento completo: https://x/q.pdf')).toBe(true)
})

test('whatsappUrl codifica o texto', () => {
  expect(whatsappUrl('a b\nc')).toBe('https://wa.me/?text=a%20b%0Ac')
})
