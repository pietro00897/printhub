import { afterEach, describe, expect, test, vi } from 'vitest'
import { Canvas2dCanvas, JsPdfCanvas, RecordingCanvas, wrapText } from './pdfCanvas'
import { layoutPlaca } from './pdfStyles/placa'
import { money, type PdfData } from './pdfStyles/shared'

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

// PNG 2x1 (2:1)
const PNG_2x1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4z8DAwPAfAAcAAf9+CLHQAAAAAElFTkSuQmCC'

describe('wrapText', () => {
  test('quebra palavra mais larga que maxWidth caractere a caractere', () => {
    const lines = wrapText('abcdefghij', 3, (t) => t.length)
    expect(lines).toEqual(['abc', 'def', 'ghi', 'j'])
  })
  test('palavra longa no meio de frase', () => {
    const lines = wrapText('oi abcdefgh ok', 4, (t) => t.length)
    expect(lines.every((l) => l.length <= 4)).toBe(true)
    expect(lines.join('')).toBe('oiabcdefghok')
  })
})

describe('money', () => {
  test('não contém U+00A0', () => {
    expect(money(4000)).not.toContain('\u00A0')
    expect(money(4000)).toBe('R$ 40,00')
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

describe('Canvas2dCanvas imagens pré-carregadas', () => {
  afterEach(() => vi.unstubAllGlobals())

  const stubImage = (failing: string[] = []) => {
    class FakeImage {
      width = 200
      height = 100
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(v: string) {
        queueMicrotask(() => (failing.includes(v) ? this.onerror?.() : this.onload?.()))
      }
    }
    vi.stubGlobal('Image', FakeImage)
  }

  test('preload omite as que falham e deduplica', async () => {
    stubImage(['bad'])
    const m = await Canvas2dCanvas.preload(['ok', 'bad', 'ok'])
    expect([...m.keys()]).toEqual(['ok'])
  })

  test('image() desenha síncrono, em ordem, com contain-fit', async () => {
    stubImage()
    const images = await Canvas2dCanvas.preload(['ok'])
    const order: string[] = []
    const drawImage = vi.fn(() => order.push('img'))
    const ctx = {
      drawImage,
      fillRect: () => order.push('rect'),
      set fillStyle(_v: string) {},
    } as unknown as CanvasRenderingContext2D
    const c = new Canvas2dCanvas(ctx, 2, images)
    c.rect(0, 0, 1, 1, '#000')
    c.image('ok', 10, 10, 40, 40)
    c.rect(0, 0, 1, 1, '#000')
    expect(order).toEqual(['rect', 'img', 'rect'])
    const args = drawImage.mock.calls[0] as unknown as number[]
    expect(args.slice(1)).toEqual([20, 40, 80, 40])
  })

  test('data URL ausente do mapa não desenha', () => {
    const drawImage = vi.fn()
    const ctx = { drawImage } as unknown as CanvasRenderingContext2D
    new Canvas2dCanvas(ctx, 2, new Map()).image('x', 0, 0, 10, 10)
    new Canvas2dCanvas(ctx, 2).image('x', 0, 0, 10, 10)
    expect(drawImage).not.toHaveBeenCalled()
  })
})
