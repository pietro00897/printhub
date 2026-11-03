import { describe, expect, test, vi } from 'vitest'
import { JsPdfCanvas } from './jsPdfCanvas'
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

// PNG 2x1 (2:1)
const PNG_2x1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4z8DAwPAfAAcAAf9+CLHQAAAAAElFTkSuQmCC'

describe('JsPdfCanvas', () => {
  test('gera blob PDF', () => {
    const c = new JsPdfCanvas()
    layoutPlaca(c, data)
    expect(c.blob().type).toBe('application/pdf')
  })
})

describe('JsPdfCanvas.image', () => {
  test('mantém contain-fit (2:1 em caixa quadrada)', () => {
    const c = new JsPdfCanvas()
    const doc = (c as unknown as { doc: { addImage: (...a: unknown[]) => unknown } }).doc
    const spy = vi.spyOn(doc, 'addImage')
    expect(() => c.image(PNG_2x1, 10, 20, 40, 40)).not.toThrow()
    const [, , x, y, w, h] = spy.mock.calls[0] as number[]
    expect(w).toBeCloseTo(40)
    expect(h).toBeCloseTo(20)
    expect(x).toBeCloseTo(10)
    expect(y).toBeCloseTo(30)
  })
})

