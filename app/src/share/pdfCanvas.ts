import { jsPDF } from 'jspdf'

export interface TextOpts {
  size: number
  bold?: boolean
  color: string
  align?: 'left' | 'right' | 'center'
  maxWidth?: number
  lineHeight?: number
}

/** Unidades em mm, origem no topo-esquerdo, página A4 (210 × 297). */
export interface PdfCanvas {
  readonly width: number
  readonly height: number
  rect(x: number, y: number, w: number, h: number, fill: string): void
  line(x1: number, y1: number, x2: number, y2: number, color: string, width?: number): void
  /** Desenha e devolve a altura usada (mm). Quebra em maxWidth. */
  text(s: string, x: number, y: number, o: TextOpts): number
  textWidth(s: string, o: Pick<TextOpts, 'size' | 'bold'>): number
  /** Imagem JPEG/PNG (data URL) encaixada (contain) na caixa. */
  image(dataUrl: string, x: number, y: number, w: number, h: number): void
  newPage(): void
}

const PT_MM = 25.4 / 72
const DEFAULT_LH = 1.15

/** Quebra gulosa por palavras; respeita '\n'. */
export function wrapText(s: string, maxWidth: number | undefined, measure: (t: string) => number): string[] {
  const out: string[] = []
  for (const para of s.split('\n')) {
    if (!maxWidth) {
      out.push(para)
      continue
    }
    let line = ''
    for (const word of para.split(' ')) {
      const next = line ? `${line} ${word}` : word
      if (!line || measure(next) <= maxWidth) {
        line = next
      } else {
        out.push(line)
        line = word
      }
      // palavra sozinha mais larga que maxWidth: quebra caractere a caractere
      if (measure(line) > maxWidth && !line.includes(' ')) {
        let chunk = ''
        for (const ch of line) {
          if (chunk && measure(chunk + ch) > maxWidth) {
            out.push(chunk)
            chunk = ch
          } else chunk += ch
        }
        line = chunk
      }
    }
    out.push(line)
  }
  return out
}

const lineHeightOf = (o: TextOpts) => o.lineHeight ?? o.size * PT_MM * DEFAULT_LH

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

/** Para miniaturas: desenha só a 1ª página; `scale` = px por mm. */
export class Canvas2dCanvas implements PdfCanvas {
  readonly width = 210
  readonly height = 297
  private page = 1

  private ctx: CanvasRenderingContext2D
  private scale: number

  private images: Map<string, HTMLImageElement>

  constructor(ctx: CanvasRenderingContext2D, scale: number, images?: Map<string, HTMLImageElement>) {
    this.ctx = ctx
    this.scale = scale
    this.images = images ?? new Map()
  }

  /** Carrega as imagens antes do layout para que image() desenhe de forma síncrona e ordenada. */
  static async preload(dataUrls: string[]): Promise<Map<string, HTMLImageElement>> {
    const map = new Map<string, HTMLImageElement>()
    await Promise.all(
      [...new Set(dataUrls)].map(
        (url) =>
          new Promise<void>((resolve) => {
            const img = new Image()
            img.onload = () => {
              map.set(url, img)
              resolve()
            }
            img.onerror = () => resolve()
            img.src = url
          }),
      ),
    )
    return map
  }

  private get on() {
    return this.page === 1
  }

  private font(o: Pick<TextOpts, 'size' | 'bold'>) {
    this.ctx.font = `${o.bold ? 'bold ' : ''}${o.size * PT_MM * this.scale}px Helvetica, Arial, sans-serif`
  }

  rect(x: number, y: number, w: number, h: number, fill: string) {
    if (!this.on) return
    this.ctx.fillStyle = fill
    this.ctx.fillRect(x * this.scale, y * this.scale, w * this.scale, h * this.scale)
  }

  line(x1: number, y1: number, x2: number, y2: number, color: string, width = 0.2) {
    if (!this.on) return
    this.ctx.strokeStyle = color
    this.ctx.lineWidth = width * this.scale
    this.ctx.beginPath()
    this.ctx.moveTo(x1 * this.scale, y1 * this.scale)
    this.ctx.lineTo(x2 * this.scale, y2 * this.scale)
    this.ctx.stroke()
  }

  text(s: string, x: number, y: number, o: TextOpts): number {
    this.font(o)
    const lines = wrapText(s, o.maxWidth, (t) => this.ctx.measureText(t).width / this.scale)
    const lh = lineHeightOf(o)
    if (this.on) {
      this.ctx.fillStyle = o.color
      this.ctx.textAlign = o.align ?? 'left'
      this.ctx.textBaseline = 'alphabetic'
      lines.forEach((l, i) => this.ctx.fillText(l, x * this.scale, (y + i * lh) * this.scale))
    }
    return lines.length * lh
  }

  textWidth(s: string, o: Pick<TextOpts, 'size' | 'bold'>): number {
    this.font(o)
    return this.ctx.measureText(s).width / this.scale
  }

  image(dataUrl: string, x: number, y: number, w: number, h: number) {
    if (!this.on) return
    const img = this.images.get(dataUrl)
    if (!img) return
    const r = Math.min(w / img.width, h / img.height)
    const iw = img.width * r
    const ih = img.height * r
    this.ctx.drawImage(img, (x + (w - iw) / 2) * this.scale, (y + (h - ih) / 2) * this.scale, iw * this.scale, ih * this.scale)
  }

  newPage() {
    this.page++
  }
}

/** Dublê de teste: grava as chamadas. */
export class RecordingCanvas implements PdfCanvas {
  readonly width = 210
  readonly height = 297
  calls: { op: string; args: unknown[] }[] = []
  pages = 1

  private rec(op: string, ...args: unknown[]) {
    this.calls.push({ op, args })
  }

  rect(x: number, y: number, w: number, h: number, fill: string) {
    this.rec('rect', x, y, w, h, fill)
  }

  line(x1: number, y1: number, x2: number, y2: number, color: string, width?: number) {
    this.rec('line', x1, y1, x2, y2, color, width)
  }

  text(s: string, x: number, y: number, o: TextOpts): number {
    this.rec('text', s, x, y, o)
    const lines = wrapText(s, o.maxWidth, (t) => this.textWidth(t, o))
    return lines.length * lineHeightOf(o)
  }

  textWidth(s: string, o: Pick<TextOpts, 'size' | 'bold'>): number {
    return s.length * o.size * PT_MM * 0.5
  }

  image(dataUrl: string, x: number, y: number, w: number, h: number) {
    this.rec('image', dataUrl, x, y, w, h)
  }

  newPage() {
    this.pages++
    this.rec('newPage')
  }

  texts(): string[] {
    return this.calls.filter((c) => c.op === 'text').map((c) => c.args[0] as string)
  }
}
