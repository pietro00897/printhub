import { jsPDF } from 'jspdf'
import { lineHeightOf, PT_MM, wrapText, type PdfCanvas, type TextOpts } from './pdfCanvas'

export class JsPdfCanvas implements PdfCanvas {
  readonly width = 210
  readonly height = 297
  private doc = new jsPDF({ unit: 'mm', format: 'a4' })

  private font(o: Pick<TextOpts, 'size' | 'bold'>) {
    this.doc.setFont('helvetica', o.bold ? 'bold' : 'normal')
    this.doc.setFontSize(o.size)
  }

  rect(x: number, y: number, w: number, h: number, fill: string) {
    this.doc.setFillColor(fill)
    this.doc.rect(x, y, w, h, 'F')
  }

  line(x1: number, y1: number, x2: number, y2: number, color: string, width = 0.2) {
    this.doc.setDrawColor(color)
    this.doc.setLineWidth(width)
    this.doc.line(x1, y1, x2, y2)
  }

  text(s: string, x: number, y: number, o: TextOpts): number {
    this.font(o)
    this.doc.setTextColor(o.color)
    const lines = wrapText(s, o.maxWidth, (t) => this.doc.getTextWidth(t))
    const lh = lineHeightOf(o)
    this.doc.text(lines, x, y, { align: o.align ?? 'left', lineHeightFactor: lh / (o.size * PT_MM) })
    return lines.length * lh
  }

  textWidth(s: string, o: Pick<TextOpts, 'size' | 'bold'>): number {
    this.font(o)
    return this.doc.getTextWidth(s)
  }

  image(dataUrl: string, x: number, y: number, w: number, h: number) {
    const props = this.doc.getImageProperties(dataUrl)
    const r = Math.min(w / props.width, h / props.height)
    const iw = props.width * r
    const ih = props.height * r
    this.doc.addImage(dataUrl, props.fileType, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih)
  }

  newPage() {
    this.doc.addPage()
  }

  blob(): Blob {
    return this.doc.output('blob')
  }
}
