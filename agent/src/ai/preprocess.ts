import jpeg from 'jpeg-js'

export const MODEL_SIZE = 416

interface Rgba {
  width: number
  height: number
  data: Uint8Array
}

/**
 * Fontes com ao menos 2× o alvo nas duas dimensões são reduzidas antes do bilinear por média de blocos
 * inteiros f×f (barato, e o bilinear sozinho sub-amostraria e criaria aliasing). Senão devolve a própria imagem.
 */
export function boxDownscale(img: Rgba, size: number): Rgba {
  const f = Math.floor(Math.min(img.width, img.height) / size)
  if (f < 2) return img
  const w = Math.floor(img.width / f)
  const h = Math.floor(img.height / f)
  const out = new Uint8Array(w * h * 4)
  const area = f * f
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0
      let g = 0
      let b = 0
      for (let dy = 0; dy < f; dy++) {
        let i = ((y * f + dy) * img.width + x * f) * 4
        for (let dx = 0; dx < f; dx++, i += 4) {
          r += img.data[i]!
          g += img.data[i + 1]!
          b += img.data[i + 2]!
        }
      }
      const o = (y * w + x) * 4
      out[o] = Math.round(r / area)
      out[o + 1] = Math.round(g / area)
      out[o + 2] = Math.round(b / area)
      out[o + 3] = 255
    }
  }
  return { width: w, height: h, data: out }
}

/**
 * JPEG → tensor CHW, RGB, float32 / 255, com resize bilinear para `size`×`size`.
 * Passe `out` (tamanho 3·size·size) para reaproveitar o buffer entre chamadas.
 */
export function preprocess(jpegData: Buffer, size = MODEL_SIZE, out?: Float32Array): Float32Array {
  const img = jpeg.decode(jpegData, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 1024, maxMemoryUsageInMB: 1024 })
  const { width: sw, height: sh, data } = boxDownscale(img, size)
  const plane = size * size
  const res = out && out.length === 3 * plane ? out : new Float32Array(3 * plane)
  const xScale = sw / size
  const yScale = sh / size
  for (let y = 0; y < size; y++) {
    const fy = Math.max(0, (y + 0.5) * yScale - 0.5)
    const y0 = Math.min(sh - 1, Math.floor(fy))
    const y1 = Math.min(sh - 1, y0 + 1)
    const wy = fy - y0
    for (let x = 0; x < size; x++) {
      const fx = Math.max(0, (x + 0.5) * xScale - 0.5)
      const x0 = Math.min(sw - 1, Math.floor(fx))
      const x1 = Math.min(sw - 1, x0 + 1)
      const wx = fx - x0
      const i00 = (y0 * sw + x0) * 4
      const i01 = (y0 * sw + x1) * 4
      const i10 = (y1 * sw + x0) * 4
      const i11 = (y1 * sw + x1) * 4
      const o = y * size + x
      for (let c = 0; c < 3; c++) {
        const top = data[i00 + c]! * (1 - wx) + data[i01 + c]! * wx
        const bot = data[i10 + c]! * (1 - wx) + data[i11 + c]! * wx
        res[c * plane + o] = (top * (1 - wy) + bot * wy) / 255
      }
    }
  }
  return res
}
