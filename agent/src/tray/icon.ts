/** Ícone da bandeja: bico de impressora 3D sobre três camadas, com um ponto de estado no canto. */

export type IconKind = 'idle' | 'working' | 'paused' | 'offline'

type Rgb = readonly [number, number, number]

const BG: Rgb = [0x1e, 0x29, 0x3b]
const ORANGE: Rgb = [0xf9, 0x73, 0x16]

/** Cor do ponto de estado. */
export const STATE_COLORS: Record<IconKind, Rgb> = {
  idle: [0x22, 0xc5, 0x5e],
  working: [0x3b, 0x82, 0xf6],
  paused: [0x94, 0xa3, 0xb8],
  offline: [0xef, 0x44, 0x44],
}

export const ICON_SIZES = [16, 20, 24, 32, 48] as const

function inRoundRect(x: number, y: number, x0: number, y0: number, x1: number, y1: number, r: number): boolean {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false
  const cx = Math.min(Math.max(x, x0 + r), x1 - r)
  const cy = Math.min(Math.max(y, y0 + r), y1 - r)
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r
}

/** Faixa que vai da largura (a0..a1) em y0 até (b0..b1) em y1. */
function inTrapezoid(x: number, y: number, y0: number, y1: number, a0: number, a1: number, b0: number, b1: number): boolean {
  if (y < y0 || y > y1) return false
  const t = (y - y0) / (y1 - y0)
  return x >= a0 + (b0 - a0) * t && x <= a1 + (b1 - a1) * t
}

/** Cor do ponto (x, y) no espaço 0..1, ou null se for transparente. */
function colorAt(x: number, y: number, kind: IconKind): Rgb | null {
  if (!inRoundRect(x, y, 0, 0, 1, 1, 0.2)) return null
  const d = Math.hypot(x - 0.74, y - 0.74)
  if (d <= 0.17) return STATE_COLORS[kind]
  if (d <= 0.22) return BG // borda do ponto
  if (inRoundRect(x, y, 0.28, 0.12, 0.72, 0.32, 0.04)) return ORANGE // aquecedor
  if (inTrapezoid(x, y, 0.32, 0.46, 0.34, 0.66, 0.43, 0.57)) return ORANGE // afunilamento
  if (inTrapezoid(x, y, 0.46, 0.6, 0.43, 0.57, 0.5, 0.5)) return ORANGE // ponta
  for (const y0 of [0.66, 0.76, 0.86]) {
    if (inRoundRect(x, y, 0.14, y0, 0.86, y0 + 0.07, 0.03)) return ORANGE // camadas
  }
  return BG
}

const SS = 4 // supersampling 4x4 por pixel

function dibFor(size: number, kind: IconKind): Buffer {
  const pixels = Buffer.alloc(size * size * 4)
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0
      let g = 0
      let b = 0
      let hits = 0
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = colorAt((px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size, kind)
          if (!c) continue
          r += c[0]
          g += c[1]
          b += c[2]
          hits++
        }
      }
      if (hits === 0) continue
      // BMP guarda as linhas de baixo para cima
      const o = ((size - 1 - py) * size + px) * 4
      pixels[o] = Math.round(b / hits)
      pixels[o + 1] = Math.round(g / hits)
      pixels[o + 2] = Math.round(r / hits)
      pixels[o + 3] = Math.round((255 * hits) / (SS * SS))
    }
  }
  const mask = Buffer.alloc(Math.ceil(size / 32) * 4 * size) // máscara AND zerada: o alfa manda
  const dib = Buffer.alloc(40)
  dib.writeUInt32LE(40, 0)
  dib.writeInt32LE(size, 4)
  dib.writeInt32LE(size * 2, 8) // altura dobrada (XOR + AND)
  dib.writeUInt16LE(1, 12)
  dib.writeUInt16LE(32, 14)
  dib.writeUInt32LE(pixels.length + mask.length, 20)
  return Buffer.concat([dib, pixels, mask])
}

/** Monta o .ico com todos os tamanhos. */
export function makeIco(kind: IconKind = 'idle'): Buffer {
  const images = ICON_SIZES.map((s) => dibFor(s, kind))
  const header = Buffer.alloc(6 + 16 * images.length)
  header.writeUInt16LE(1, 2) // tipo: ícone
  header.writeUInt16LE(images.length, 4)
  let offset = header.length
  images.forEach((data, i) => {
    const e = 6 + i * 16
    header[e] = ICON_SIZES[i]
    header[e + 1] = ICON_SIZES[i]
    header.writeUInt16LE(1, e + 4) // planos
    header.writeUInt16LE(32, e + 6)
    header.writeUInt32LE(data.length, e + 8)
    header.writeUInt32LE(offset, e + 12)
    offset += data.length
  })
  return Buffer.concat([header, ...images])
}

const cache = new Map<IconKind, string>()

/** O .ico em base64 para o estado dado (com cache). */
export function makeIcoBase64(kind: IconKind = 'idle'): string {
  let v = cache.get(kind)
  if (!v) {
    v = makeIco(kind).toString('base64')
    cache.set(kind, v)
  }
  return v
}
