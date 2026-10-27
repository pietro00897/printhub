import type { PdfStyle } from '../domain/types'
import { JsPdfCanvas, type PdfCanvas } from './pdfCanvas'
import { hasItemImages } from './pdfStyles/blocks'
import { layoutClaro } from './pdfStyles/claro'
import { layoutCompacto } from './pdfStyles/compacto'
import { layoutPlaca } from './pdfStyles/placa'
import type { PdfData } from './pdfStyles/shared'
import { layoutVitrine } from './pdfStyles/vitrine'

export type { PdfData, PdfItem } from './pdfStyles/shared'

const LAYOUTS: Record<PdfStyle, (doc: PdfCanvas, data: PdfData) => void> = {
  placa: layoutPlaca,
  claro: layoutClaro,
  vitrine: layoutVitrine,
  compacto: layoutCompacto,
}

/** Sem imagens a mostrar, todo estilo usa a tabela do Placa. */
export function layoutFor(style: PdfStyle, data: PdfData): (doc: PdfCanvas, data: PdfData) => void {
  return hasItemImages(data) ? LAYOUTS[style] : layoutPlaca
}

export function generateQuotePdf(data: PdfData, style: PdfStyle = 'placa'): Blob {
  const doc = new JsPdfCanvas()
  layoutFor(style, data)(doc, data)
  return doc.blob()
}
