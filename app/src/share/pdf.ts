import type { PdfStyle } from '../domain/types'
import { JsPdfCanvas } from './pdfCanvas'
import { layoutPlaca } from './pdfStyles/placa'
import type { PdfData } from './pdfStyles/shared'

export type { PdfData, PdfItem } from './pdfStyles/shared'

/** Por ora todos os estilos usam o layout Placa. */
export function generateQuotePdf(data: PdfData, _style: PdfStyle = 'placa'): Blob {
  const doc = new JsPdfCanvas()
  layoutPlaca(doc, data)
  return doc.blob()
}
