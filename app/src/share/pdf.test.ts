import { describe, expect, test } from 'vitest'
import { generateQuotePdf, type PdfData } from './pdf'

const base: PdfData = {
  headerName: 'PrintHub 3D',
  headerContact: '(11) 99999-0000',
  customer: 'Marina Souza',
  description: 'Suporte de headset em PLA preto',
  quantity: 2,
  finalPriceCents: 7628,
  validityDays: 7,
  createdAt: '2026-10-13T12:00:00.000Z',
}

async function pdfText(d: PdfData): Promise<string> {
  const buf = await generateQuotePdf(d).arrayBuffer()
  return new TextDecoder('latin1').decode(buf)
}

describe('generateQuotePdf', () => {
  test('gera um PDF', () => {
    const blob = generateQuotePdf(base)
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
    const t = await pdfText({ ...base, customer: '', description: '' })
    expect(t).not.toContain('Cliente')
    expect(t).not.toContain('—')
    expect(t).toContain('Peça impressa em 3D')
  })

  test('não vaza dados de custo ou lucro', async () => {
    const t = await pdfText(base)
    expect(t).not.toMatch(/Custo|Lucro/i)
  })
})
