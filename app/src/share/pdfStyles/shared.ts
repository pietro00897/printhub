import { formatBRL } from '../../domain/money'
import type { PdfCanvas } from '../pdfCanvas'

export interface PdfItem {
  name: string
  quantity: number
  unitPriceCents: number
  subtotalCents: number
  imageDataUrl: string | null
}

export interface PdfData {
  headerName: string
  headerContact: string
  customer: string
  description: string
  items: PdfItem[]
  finalPriceCents: number
  validityDays: number
  createdAt: string
  showImages: boolean
}

export const COLORS = {
  grafite: '#20262C',
  chapa: '#EEF0EC',
  dourado: '#E0B04F',
  douradoEscuro: '#B8862B',
  mesa: '#9C7428',
  cinza: '#59616A',
  cinzaClaro: '#A9B1B8',
  filete: '#C9CEC8',
}

export const PAGE_W = 210
export const MX = 20

export const money = (cents: number): string => formatBRL(cents).replace(/\u00A0/g, ' ')

export function validUntil(createdAt: string, days: number): string {
  const d = new Date(createdAt)
  d.setDate(d.getDate() + days)
  return d.toLocaleDateString('pt-BR')
}

/** Marca de camadas (4 barras); `scale` 1 = tamanho do cabeçalho Placa. */
export function drawLayersMark(doc: PdfCanvas, x: number, y: number, scale: number): void {
  const r = (dx: number, dy: number, w: number, h: number, c: string) => doc.rect(x + dx * scale, y + dy * scale, w * scale, h * scale, c)
  r(3, 0, 12, 3, COLORS.dourado)
  r(1.5, 4.5, 15, 3, '#E8EBE6')
  r(2.5, 9, 13, 3, COLORS.cinzaClaro)
  r(0, 13.5, 18, 2, COLORS.mesa)
}

export function drawFooter(doc: PdfCanvas, data: PdfData): void {
  doc.line(MX, 276, PAGE_W - MX, 276, COLORS.filete)
  doc.text(data.headerName, MX, 282, { size: 9, color: COLORS.cinza })
  doc.text(`Orçamento válido por ${data.validityDays} dias.`, PAGE_W - MX, 282, { size: 9, color: COLORS.cinza, align: 'right' })
}
