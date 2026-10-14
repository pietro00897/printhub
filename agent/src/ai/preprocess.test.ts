import jpeg from 'jpeg-js'
import { describe, expect, it, vi } from 'vitest'
import { boxDownscale, preprocess } from './preprocess'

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

  it('foto grande (>= 2× o alvo): reduz por média de blocos antes do bilinear', () => {
    // xadrez 1×1 de preto/branco: sem a média de blocos o bilinear amostraria 0 ou 1; com ela, cinza
    const w = 1000
    const data = Buffer.alloc(w * w * 4, 255)
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) if ((x + y) % 2 === 0) for (let c = 0; c < 3; c++) data[(y * w + x) * 4 + c] = 0
    const out = preprocess(Buffer.from(jpeg.encode({ data, width: w, height: w }, 100).data))
    let min = 1
    let max = 0
    for (const v of out) {
      if (v < min) min = v
      if (v > max) max = v
    }
    expect(min).toBeGreaterThan(0.3)
    expect(max).toBeLessThan(0.7)
  })

  it('boxDownscale: média exata dos blocos e passa direto quando a fonte é pequena', () => {
    const data = new Uint8Array(4 * 4 * 4)
    for (let i = 0; i < 16; i++) data.set([i < 8 ? 0 : 200, 100, 50, 255], i * 4)
    const small = { width: 4, height: 4, data }
    expect(boxDownscale(small, 4)).toBe(small) // f = 1
    const r = boxDownscale(small, 2) // f = 2
    expect([r.width, r.height]).toEqual([2, 2])
    expect(Array.from(r.data.slice(0, 4))).toEqual([0, 100, 50, 255])
    expect(Array.from(r.data.slice(12, 16))).toEqual([200, 100, 50, 255])
  })

  it('decodifica com os limites do jpeg-js elevados para 1024', () => {
    const spy = vi.spyOn(jpeg, 'decode')
    preprocess(solid(8, 6, [1, 2, 3]), 4)
    expect(spy).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ maxResolutionInMP: 1024, maxMemoryUsageInMB: 1024 }))
    spy.mockRestore()
  })
})
