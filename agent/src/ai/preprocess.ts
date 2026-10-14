import jpeg from 'jpeg-js'

export const MODEL_SIZE = 416

/**
 * JPEG → tensor CHW, RGB, float32 / 255, com resize bilinear para `size`×`size`.
 * Passe `out` (tamanho 3·size·size) para reaproveitar o buffer entre chamadas.
 */
export function preprocess(jpegData: Buffer, size = MODEL_SIZE, out?: Float32Array): Float32Array {
  const img = jpeg.decode(jpegData, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 256 })
  const { width: sw, height: sh, data } = img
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
