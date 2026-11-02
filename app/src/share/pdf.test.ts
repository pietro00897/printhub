import { describe, expect, test } from 'vitest'
import { generateQuotePdf, type PdfData } from './pdf'

const base: PdfData = {
  headerName: 'PrintHub 3D',
  headerContact: '(11) 99999-0000',
  customer: 'Marina Souza',
  description: 'Suporte de headset em PLA preto',
  items: [{ name: 'Suporte', quantity: 2, unitPriceCents: 3814, subtotalCents: 7628, imageDataUrl: null }],
  finalPriceCents: 7628,
  validityDays: 7,
  createdAt: '2026-10-13T12:00:00.000Z',
  showImages: false,
}

async function pdfText(d: PdfData): Promise<string> {
  const buf = await (await generateQuotePdf(d)).arrayBuffer()
  return new TextDecoder('latin1').decode(buf)
}

describe('generateQuotePdf', () => {
  test('gera um PDF', async () => {
    const blob = await generateQuotePdf(base)
    expect(blob.type).toBe('application/pdf')
    expect(blob.size).toBeGreaterThan(500)
  })

  test('contém nome, título, dados, validade e total', async () => {
    const t = await pdfText(base)
    expect(t).toContain('PrintHub 3D')
    expect(t).toContain('\\(11\\) 99999-0000') // parênteses escapados em strings PDF
    expect(t).toContain('Orçamento')
    expect(t).toContain('Marina Souza')
    expect(t).toContain('Suporte de headset em PLA preto')
    expect(t).toContain('Quantidade')
    expect(t).toContain('Válido até 20/10/2026')
    expect(t).toContain('Orçamento válido por 7 dias.')
    expect(t).toContain('R$ 76,28')
  })

  test('omite a linha do cliente quando vazio e usa descrição padrão', async () => {
    const t = await pdfText({ ...base, customer: '', description: '', items: [{ ...base.items[0], name: '' }] })
    expect(t).not.toContain('Cliente')
    expect(t).not.toContain('—')
    expect(t).toContain('Peça impressa em 3D')
  })

  test('1 item mantém o layout com Quantidade e sem tabela', async () => {
    const t = await pdfText(base)
    expect(t).not.toContain('Qtd.')
  })

  test('vários itens mostram a tabela com nomes, valores e total', async () => {
    const t = await pdfText({
      ...base,
      description: 'Mesa lateral',
      items: [
        { name: 'Pé da mesa', quantity: 4, unitPriceCents: 1000, subtotalCents: 4000, imageDataUrl: null },
        { name: 'Tampo redondo em PETG laranja com borda chanfrada e acabamento fosco', quantity: 1, unitPriceCents: 12000, subtotalCents: 12000, imageDataUrl: null },
      ],
      finalPriceCents: 16000,
    })
    for (const s of ['Item', 'Qtd.', 'Unitário', 'Subtotal', 'Pé da mesa', 'Tampo redondo', 'Pedido', 'Mesa lateral', 'R$ 40,00', 'R$ 160,00']) {
      expect(t).toContain(s)
    }
    expect(t).not.toContain('Quantidade')
    expect(t).not.toMatch(/Custo|Lucro/i)
  })

  test('não vaza dados de custo ou lucro', async () => {
    const t = await pdfText(base)
    expect(t).not.toMatch(/Custo|Lucro/i)
  })
})
