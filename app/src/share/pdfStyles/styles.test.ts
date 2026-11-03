import { describe, expect, test } from 'vitest'
import { generateQuotePdf, layoutFor } from '../pdf'
import { RecordingCanvas } from '../pdfCanvas'
import { SAMPLE_IMAGES, samplePdfData } from '../pdfSample'
import { layoutClaro } from './claro'
import { layoutCompacto } from './compacto'
import { layoutPlaca } from './placa'
import { money, type PdfData } from './shared'
import { layoutVitrine } from './vitrine'

const styles = [
  ['placa', layoutPlaca],
  ['claro', layoutClaro],
  ['vitrine', layoutVitrine],
  ['compacto', layoutCompacto],
] as const

function manyItems(n: number): PdfData {
  const d = samplePdfData()
  d.items = Array.from({ length: n }, (_, i) => ({
    name: `Peça ${i + 1}`,
    quantity: 2,
    unitPriceCents: 1000 + i,
    subtotalCents: 2000 + 2 * i,
    imageDataUrl: SAMPLE_IMAGES.orange,
  }))
  return d
}

function run(layout: (c: RecordingCanvas, d: PdfData) => void, d: PdfData) {
  const c = new RecordingCanvas()
  layout(c, d)
  return c
}

const images = (c: RecordingCanvas) => c.calls.filter((x) => x.op === 'image')

describe.each(styles)('layout %s com imagens', (name, layout) => {
  test('desenha imagem por item, nomes, subtotais e total', () => {
    const d = samplePdfData()
    d.items = d.items.slice(0, 2)
    const c = run(layout, d)
    expect(images(c)).toHaveLength(2)
    const all = c.texts().join('\n')
    expect(all).toContain('Pé da mesa')
    expect(all).toContain(money(4000))
    expect(all).toContain(money(12000))
    expect(all).toContain(money(d.finalPriceCents))
    expect(all).toContain('PrintHub 3D')
    expect(all).toContain('Marina Souza')
    expect(all).toContain('Mesa lateral')
    expect(all).not.toMatch(/Custo|Lucro/)
    expect(name).toBeTruthy()
  })

  test('omite cliente e pedido vazios', () => {
    const c = run(layout, { ...samplePdfData(), customer: '', description: '' })
    const all = c.texts().join('\n')
    expect(all).not.toContain('Cliente')
    expect(all).not.toContain('Pedido')
  })

  test('muitos itens: pagina, rodapé em cada página, imagens abaixo do limite', () => {
    const c = run(layout, manyItems(14))
    expect(c.pages).toBeGreaterThan(1)
    for (const i of images(c)) {
      const [, , y, , h] = i.args as number[]
      expect(y + h).toBeLessThanOrEqual(262)
    }
    const footers = c.texts().filter((t) => t.startsWith('Orçamento válido por'))
    expect(footers).toHaveLength(c.pages)
    expect(c.texts().filter((t) => t === 'R$ 175,00' || t === money(17500))).toHaveLength(1)
  })

  test('item sem imagem entre itens com imagem não quebra', () => {
    const d = samplePdfData()
    d.items[1] = { ...d.items[1], imageDataUrl: null }
    const c = run(layout, d)
    expect(images(c)).toHaveLength(2)
    expect(c.texts().join('\n')).toContain('Puxador')
  })
})

test('vitrine: imagem na largura útil, no máximo 90 mm de altura', () => {
  const c = run(layoutVitrine, samplePdfData())
  for (const i of images(c)) {
    const [, x, , w, h] = i.args as number[]
    expect(x).toBe(20)
    expect(w).toBe(170)
    expect(h).toBeLessThanOrEqual(90)
  }
})

test('placa com imagens: imagem 50 x 50 mm', () => {
  const c = run(layoutPlaca, samplePdfData())
  for (const i of images(c)) {
    const [, , , w, h] = i.args as number[]
    expect([w, h]).toEqual([50, 50])
  }
})

test('compacto: miniaturas 15 x 15 e cabeçalho da tabela repetido por página', () => {
  const c = run(layoutCompacto, manyItems(30))
  for (const i of images(c)) {
    const [, , , w, h] = i.args as number[]
    expect([w, h]).toEqual([15, 15])
  }
  expect(c.pages).toBeGreaterThan(1)
  expect(c.texts().filter((t) => t === 'Subtotal')).toHaveLength(c.pages)
})

describe('generateQuotePdf', () => {
  test('sem imagem em nenhum item cai no Placa em tabela, qualquer estilo', () => {
    const d = samplePdfData()
    d.items = d.items.map((i) => ({ ...i, imageDataUrl: null }))
    const placa = new RecordingCanvas()
    layoutPlaca(placa, d)
    expect(images(placa)).toHaveLength(0)
    expect(placa.texts()).toContain('Qtd.')
    for (const s of ['vitrine', 'claro', 'compacto'] as const) {
      const c = run(layoutFor(s, d), d)
      expect(c.calls).toEqual(placa.calls)
    }
  })

  test('showImages falso também cai no Placa', () => {
    const d = { ...samplePdfData(), showImages: false }
    const c = run(layoutFor('vitrine', d), d)
    expect(images(c)).toHaveLength(0)
    expect(c.texts()).toContain('Qtd.')
  })

  test.each(['placa', 'claro', 'vitrine', 'compacto'] as const)('PDF real %s contém nomes e total', async (s) => {
    const buf = await (await generateQuotePdf(samplePdfData(), s)).arrayBuffer()
    const t = new TextDecoder('latin1').decode(buf)
    expect(t).toContain('Tampo redondo')
    expect(t).toContain('Puxador')
    expect(t).toContain('R$ 175,00')
  })
})


function pagesOf(c: RecordingCanvas): string[][] {
  const out: string[][] = [[]]
  for (const x of c.calls) {
    if (x.op === 'newPage') out.push([])
    else if (x.op === 'text') out[out.length - 1].push(x.args[0] as string)
  }
  return out
}

describe.each(styles)('total acompanha o último item (%s)', (_name, layout) => {
  test('o total nunca fica sozinho numa página', () => {
    for (let n = 1; n <= 30; n++) {
      const d = manyItems(n)
      const pages = pagesOf(run(layout, d))
      const total = money(d.finalPriceCents)
      const last = pages[pages.length - 1]
      expect(last.some((t) => t === total), `n=${n} total`).toBe(true)
      const hasItem = last.some((t) => d.items.some((it) => t.includes(money(it.subtotalCents))))
      expect(hasItem, `n=${n} item com o total`).toBe(true)
    }
  })
})

test('placa sem imagem: rodapé em cada página', () => {
  const d = manyItems(30)
  d.items = d.items.map((i) => ({ ...i, imageDataUrl: null }))
  const c = run(layoutPlaca, d)
  expect(c.pages).toBeGreaterThan(1)
  expect(c.texts().filter((t) => t.startsWith('Orçamento válido por'))).toHaveLength(c.pages)
})

describe('2 itens com imagem cabem em 1 página (sem espaço sobrando)', () => {
  const two = (): PdfData => {
    const d = samplePdfData()
    d.items = d.items.slice(0, 2)
    d.finalPriceCents = d.items.reduce((s, i) => s + i.subtotalCents, 0)
    return d
  }
  test.each([['placa', layoutPlaca], ['claro', layoutClaro]] as const)('%s', (_n, layout) => {
    const c = run(layout, two())
    expect(c.pages).toBe(1)
  })

  test('vitrine: imagens de 90 mm, o 2º item não cabe mesmo na página 1', () => {
    const c = run(layoutVitrine, two())
    expect(c.pages).toBe(2)
    const first = images(c)[0].args as number[]
    // sobra na página 1 menos que um item (a imagem sozinha tem 90 mm)
    expect(262 - (first[2] + 90 + 4 + 5.5 + 7 + 6)).toBeLessThan(90 + 4 + 5.5 + 7 + 6)
  })
})
