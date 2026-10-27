import { describe, expect, test } from 'vitest'
import { Canvas2dCanvas, JsPdfCanvas, RecordingCanvas } from './pdfCanvas'
import { layoutPlaca } from './pdfStyles/placa'
import type { PdfData } from './pdfStyles/shared'

const data: PdfData = {
  headerName: 'PrintHub 3D',
  headerContact: '(11) 99999-0000',
  customer: 'Marina Souza',
  description: 'Mesa lateral',
  items: [
    { name: 'Pé da mesa', quantity: 4, unitPriceCents: 1000, subtotalCents: 4000, imageDataUrl: null },
    { name: 'Puxador', quantity: 2, unitPriceCents: 750, subtotalCents: 1500, imageDataUrl: null },
  ],
  finalPriceCents: 5500,
  validityDays: 7,
  createdAt: '2026-10-13T12:00:00.000Z',
  showImages: false,
}

describe('RecordingCanvas', () => {
  test('grava as operações, textos e páginas', () => {
    const c = new RecordingCanvas()
    c.rect(0, 0, 10, 10, '#000')
    c.text('olá', 1, 2, { size: 10, color: '#000' })
    c.image('data:image/png;base64,AAAA', 0, 0, 5, 5)
    c.newPage()
    expect(c.calls.map((x) => x.op)).toEqual(['rect', 'text', 'image', 'newPage'])
    expect(c.texts()).toEqual(['olá'])
    expect(c.pages).toBe(2)
    expect(c.width).toBe(210)
    expect(c.height).toBe(297)
  })
})

describe('layoutPlaca', () => {
  test('2 itens sem imagem desenham a tabela e nenhuma imagem', () => {
    const c = new RecordingCanvas()
    layoutPlaca(c, data)
    const t = c.texts()
    for (const s of ['Item', 'Qtd.', 'Unitário', 'Subtotal', 'Pé da mesa', 'Puxador', 'R$ 55,00']) expect(t).toContain(s)
    expect(c.calls.some((x) => x.op === 'image')).toBe(false)
  })
})

describe('JsPdfCanvas', () => {
  test('gera blob PDF', () => {
    const c = new JsPdfCanvas()
    layoutPlaca(c, data)
    expect(c.blob().type).toBe('application/pdf')
  })
})

describe('Canvas2dCanvas', () => {
  test('desenha só a 1ª página', () => {
    const calls: string[] = []
    const ctx = new Proxy(
      {},
      {
        get: (_t, k) => (typeof k === 'string' && k !== 'then' ? () => calls.push(k) : undefined),
        set: () => true,
      },
    ) as unknown as CanvasRenderingContext2D
    const c = new Canvas2dCanvas(ctx, 2)
    c.rect(0, 0, 10, 10, '#000')
    const n = calls.length
    c.newPage()
    c.rect(0, 0, 10, 10, '#000')
    expect(calls.length).toBe(n)
    expect(n).toBeGreaterThan(0)
  })
})
