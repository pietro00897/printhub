import jpeg from 'jpeg-js'
import { describe, expect, it } from 'vitest'
import { preprocess } from './preprocess'

function solid(w: number, h: number, rgb: [number, number, number]): Buffer {
  const data = Buffer.alloc(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = rgb[0]
    data[i * 4 + 1] = rgb[1]
    data[i * 4 + 2] = rgb[2]
    data[i * 4 + 3] = 255
  }
  return Buffer.from(jpeg.encode({ data, width: w, height: h }, 100).data)
}

describe('preprocess', () => {
  it('imagem 2×2 sólida: dimensões CHW e valores / 255', () => {
    const out = preprocess(solid(2, 2, [255, 0, 128]), 4)
    expect(out).toBeInstanceOf(Float32Array)
    expect(out.length).toBe(3 * 4 * 4)
    for (let i = 0; i < 16; i++) {
      expect(out[i]).toBeGreaterThan(0.95) // R
      expect(out[16 + i]).toBeLessThan(0.05) // G
      expect(out[32 + i]).toBeGreaterThan(0.45) // B ≈ 128/255
      expect(out[32 + i]).toBeLessThan(0.56)
    }
  })

  it('tamanho padrão 416 e reaproveitamento do buffer', () => {
    const buf = new Float32Array(3 * 416 * 416)
    const a = preprocess(solid(8, 6, [10, 20, 30]), 416, buf)
    expect(a).toBe(buf)
    expect(preprocess(solid(8, 6, [10, 20, 30])).length).toBe(3 * 416 * 416)
  })

  it('interpola bilinear entre pixels (esquerda preta, direita branca)', () => {
    const w = 2
    const h = 2
    const data = Buffer.alloc(w * h * 4, 255)
    for (const y of [0, 1]) for (let c = 0; c < 3; c++) data[(y * w) * 4 + c] = 0
    const img = Buffer.from(jpeg.encode({ data, width: w, height: h }, 100).data)
    const out = preprocess(img, 4)
    const row = [0, 1, 2, 3].map((x) => out[x])
    expect(row[0]).toBeLessThan(0.15)
    expect(row[3]).toBeGreaterThan(0.85)
    expect(row[1]).toBeLessThan(row[2]!)
    expect(row[1]).toBeGreaterThan(row[0]!)
  })
})
