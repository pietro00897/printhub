import jpeg from 'jpeg-js'
import { describe, expect, it, vi } from 'vitest'
import { createDetector, type OrtLike } from './detector'

function fakeOrt(boxes: number[], confs: number[]) {
  const run = vi.fn(async (feeds: Record<string, unknown>) => {
    void feeds
    return {
      boxes: { data: Float32Array.from(boxes), dims: [1, confs.length, 1, 4] },
      confs: { data: Float32Array.from(confs), dims: [1, confs.length, 1] },
    }
  })
  const create = vi.fn(async () => ({ inputNames: ['input'], outputNames: ['boxes', 'confs'], run }))
  class Tensor {
    type: string
    data: Float32Array
    dims: number[]
    constructor(type: string, data: Float32Array, dims: number[]) {
      this.type = type
      this.data = data
      this.dims = dims
    }
  }
  return { ort: { InferenceSession: { create }, Tensor } as unknown as OrtLike, run, create }
}

const img = Buffer.from(
  jpeg.encode({ data: Buffer.alloc(4 * 4 * 4, 128), width: 4, height: 4 }, 90).data,
)

describe('createDetector', () => {
  it('soma as confs pós-NMS e passa a entrada [1,3,416,416]', async () => {
    const { ort, run, create } = fakeOrt([0, 0, 0.5, 0.5, 0.01, 0.01, 0.51, 0.51, 0.6, 0.6, 0.9, 0.9], [0.4, 0.3, 0.2])
    const d = await createDetector({ modelPath: 'm.onnx', threads: 1, ort, inline: true })
    expect(create).toHaveBeenCalledWith('m.onnx', expect.objectContaining({ intraOpNumThreads: 1 }))
    const r = await d.detect(img)
    expect(r.detections).toHaveLength(2)
    expect(r.detections[0]!.conf).toBeCloseTo(0.4)
    expect(r.detections[1]!.conf).toBeCloseTo(0.2)
    expect(r.score).toBeCloseTo(0.6)
    const feeds = run.mock.calls[0]![0] as { input: { dims: number[]; data: Float32Array } }
    expect(feeds.input.dims).toEqual([1, 3, 416, 416])
    expect(feeds.input.data).toHaveLength(3 * 416 * 416)
  })

  it('score tem teto em 1 e reaproveita o buffer de entrada', async () => {
    const { ort, run } = fakeOrt([0, 0, 0.2, 0.2, 0.5, 0.5, 0.7, 0.7, 0.8, 0.8, 1, 1], [0.7, 0.6, 0.5])
    const d = await createDetector({ modelPath: 'm', ort, inline: true })
    expect((await d.detect(img)).score).toBe(1)
    await d.detect(img)
    const bufs = run.mock.calls.map((c) => (c[0] as { input: { data: Float32Array } }).input.data)
    expect(bufs[0]).toBe(bufs[1])
  })

  it('sem detecções: score 0', async () => {
    const { ort } = fakeOrt([0, 0, 1, 1], [0.01])
    const d = await createDetector({ modelPath: 'm', ort, inline: true })
    expect(await d.detect(img)).toEqual({ score: 0, detections: [] })
  })
})

describe.skipIf(!process.env.PRINTHUB_REAL_MODEL)('modelo real', () => {
  it('roda no modelo baixado (PRINTHUB_REAL_MODEL=<caminho do .onnx>)', async () => {
    const d = await createDetector({ modelPath: process.env.PRINTHUB_REAL_MODEL!, inline: true })
    const r = await d.detect(img)
    expect(r.score).toBeGreaterThanOrEqual(0)
    expect(r.score).toBeLessThanOrEqual(1)
  })
})
