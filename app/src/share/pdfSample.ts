import type { PdfStyle } from '../domain/types'
import type { PdfData } from './pdfStyles/shared'

// PNGs minúsculos (cores do mundo: laranja, grafite, dourado), gerados sem canvas.
const png = (b64: string) => `data:image/png;base64,${b64}`

export const SAMPLE_IMAGES = {
  orange: png('iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAIAAABvFaqvAAAAgklEQVR4nK3CCQZCYQCF0buLf25Nza80Dxo2l0cikUQiiUQiiUTraBPfcbQoGqTykkFqWTZIrSoGqXXVIrWpWaS2dYvULnNI7RsOqUPTIXVseaRObY/UueORunQDUtdeQOrWD0jdBxGpxzAi9RxFpF7jiNR7kpD6TBNS31lC6jcvIP/E19CXSsW9xwAAAABJRU5ErkJggg=='),
  black: png('iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAIAAABvFaqvAAAAVklEQVR4nM3MyQ3AMAwDQTZhiTqc9N9lmthHgHmPTiRCJ4xQhBGKNEKRheCidCGUbgQX2Y2QqxFyDUJVg1D1IFS9CC7qWYR6LoKLZi5Csw/ih9HeF/EBhTusOXow5cwAAAAASUVORK5CYII='),
  gold: png('iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAIAAABvFaqvAAAAi0lEQVR4nK3CiwrBAACG0f+9XIa5DNueShJJkiVJtIRhS0lKUpKSlKQk5Vm8xHc6mlViSAXVOFKrWgKpqJ5Eat0wkNo0DaS2rRRSu3YaqX0ng9ShayJ19EykTr0sUud+DqnLII/UdVhA6jaykLqPLaQefhGp56SE1GtaRuo9t5H6LBykvksHqV/oIv/OpKnGWYKrvAAAAABJRU5ErkJggg=='),
}

/** Orçamento de exemplo (usado nas miniaturas e nos testes). */
export function samplePdfData(): PdfData {
  return {
    headerName: 'PrintHub 3D',
    headerContact: '(11) 99999-0000',
    customer: 'Marina Souza',
    description: 'Mesa lateral',
    items: [
      { name: 'Pé da mesa', quantity: 4, unitPriceCents: 1000, subtotalCents: 4000, imageDataUrl: SAMPLE_IMAGES.orange },
      { name: 'Tampo redondo em PETG laranja com borda chanfrada', quantity: 1, unitPriceCents: 12000, subtotalCents: 12000, imageDataUrl: SAMPLE_IMAGES.black },
      { name: 'Puxador', quantity: 2, unitPriceCents: 750, subtotalCents: 1500, imageDataUrl: SAMPLE_IMAGES.gold },
    ],
    finalPriceCents: 17500,
    validityDays: 7,
    createdAt: '2026-10-13T12:00:00.000Z',
    showImages: true,
  }
}

export const PDF_STYLES: { id: PdfStyle; name: string; hint: string }[] = [
  { id: 'placa', name: 'Placa', hint: 'Faixa grafite e cards' },
  { id: 'claro', name: 'Claro', hint: 'Branco e leve' },
  { id: 'vitrine', name: 'Vitrine', hint: 'Foto grande por item' },
  { id: 'compacto', name: 'Compacto', hint: 'Tabela com miniaturas' },
]
