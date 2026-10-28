import { expect, test } from 'vitest'
import { buildWhatsAppText, whatsappUrl } from './whatsapp'

const info = { headerName: 'PrintHub 3D', customer: 'Ana', description: 'Vaso geométrico', items: [{ name: 'Vaso', quantity: 2, unitPriceCents: 4495, subtotalCents: 8990 }], finalPriceCents: 8990, validityDays: 7, pdfUrl: null }

test('texto sem link', () => {
  expect(buildWhatsAppText(info).replace(/\u00A0/g, ' ')).toBe(
    ['Olá, Ana!', 'Segue o orçamento de PrintHub 3D:', '', '• Vaso geométrico', '• Quantidade: 2', '• Valor total: R$ 89,90', '• Validade: 7 dias'].join('\n'),
  )
})

test('texto com link do PDF e cliente vazio', () => {
  const text = buildWhatsAppText({ ...info, customer: '', description: '', items: [{ ...info.items[0], name: '' }], pdfUrl: 'https://x/q.pdf' })
  expect(text.startsWith('Olá!')).toBe(true)
  expect(text).toContain('• Peça impressa em 3D')
  expect(text.endsWith('Orçamento completo: https://x/q.pdf')).toBe(true)
})

test('1 item sem descrição usa o nome do item', () => {
  const text = buildWhatsAppText({ ...info, description: '' })
  expect(text).toContain('• Vaso\n')
})

test('vários itens listam cada linha e o total', () => {
  const text = buildWhatsAppText({
    ...info,
    description: 'Mesa',
    items: [
      { name: 'Pé da mesa', quantity: 4, unitPriceCents: 1000, subtotalCents: 4000 },
      { name: 'Tampo', quantity: 1, unitPriceCents: 12000, subtotalCents: 12000 },
    ],
    finalPriceCents: 16000,
  })
  expect(text.replace(/ /g, ' ')).toBe(
    ['Olá, Ana!', 'Segue o orçamento de PrintHub 3D:', '', '• 4× Pé da mesa: R$ 40,00', '• 1× Tampo: R$ 120,00', '• Total: R$ 160,00', '• Validade: 7 dias'].join('\n'),
  )
})

test('whatsappUrl codifica o texto', () => {
  expect(whatsappUrl('a b\nc')).toBe('https://wa.me/?text=a%20b%0Ac')
})
