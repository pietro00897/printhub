import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import jpeg from 'jpeg-js'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { createDetector, type WorkerLike } from './detector'
import { attachWorker, type PortLike, type WorkerRequest, type WorkerResponse } from './workerProtocol'

const img = Buffer.from(jpeg.encode({ data: Buffer.alloc(4 * 4 * 4, 128), width: 4, height: 4 }, 90).data)

/** Worker falso: liga o lado do worker (attachWorker) ao proxy do detector, sem thread. */
function fakeWorker(create: Parameters<typeof attachWorker>[1]) {
  const toWorker = new EventEmitter()
  const toMain = new EventEmitter()
  const port: PortLike = {
    on: (_e, cb) => toWorker.on('message', cb),
    postMessage: (m: WorkerResponse) => void setImmediate(() => toMain.emit('message', m)),
  }
  attachWorker(port, create)
  const worker = Object.assign(toMain, {
    postMessage: (m: WorkerRequest) => void setImmediate(() => toWorker.emit('message', m)),
    terminate: vi.fn(async () => 0),
  }) as unknown as WorkerLike & EventEmitter & { terminate: ReturnType<typeof vi.fn> }
  return worker
}

describe('detector em worker (protocolo)', () => {
  it('init → ready, detect devolve { score, detections } e close termina o worker', async () => {
    const detect = vi.fn(async (b: Buffer) => ({ score: 0.7, detections: [{ conf: 0.7, box: { x1: 0, y1: 0, x2: 1, y2: 1 } }], len: b.length }))
    const w = fakeWorker(async () => ({ detect, close: vi.fn() }) as never)
    const d = await createDetector({ modelPath: 'm.onnx', threads: 1, createWorker: () => w })
    const r = await d.detect(img)
    expect(r.score).toBe(0.7)
    expect(r.detections).toHaveLength(1)
    expect(detect.mock.calls[0]![0].equals(img)).toBe(true)
    d.close()
    expect(w.terminate).toHaveBeenCalled()
    await expect(d.detect(img)).rejects.toThrow('Detector encerrado')
  })

  it('falha ao carregar o modelo rejeita createDetector e termina o worker', async () => {
    const w = fakeWorker(async () => {
      throw new Error('modelo corrompido')
    })
    await expect(createDetector({ modelPath: 'm', createWorker: () => w })).rejects.toThrow('modelo corrompido')
    expect(w.terminate).toHaveBeenCalled()
  })

  it('erro numa inferência rejeita só aquela chamada', async () => {
    let n = 0
    const w = fakeWorker(async () => ({ detect: async () => { if (n++ === 0) throw new Error('boom'); return { score: 0.1, detections: [] } }, close() {} }))
    const d = await createDetector({ modelPath: 'm', createWorker: () => w })
    await expect(d.detect(img)).rejects.toThrow('boom')
    expect((await d.detect(img)).score).toBe(0.1)
  })

  it('o worker morrer rejeita as pendentes e as seguintes', async () => {
    const w = fakeWorker(async () => ({ detect: () => new Promise(() => {}), close() {} }) as never)
    const d = await createDetector({ modelPath: 'm', createWorker: () => w })
    const p = d.detect(img)
    await new Promise((r) => setImmediate(r))
    w.emit('exit', 1)
    await expect(p).rejects.toThrow('encerrou (código 1)')
    await expect(d.detect(img)).rejects.toThrow('encerrou')
  })

  it('com ort falso (ou inline) não abre worker', async () => {
    const createWorker = vi.fn()
    const ort = {
      InferenceSession: { create: async () => ({ inputNames: ['i'], outputNames: ['boxes', 'confs'], run: async () => ({ boxes: { data: [], dims: [] }, confs: { data: [], dims: [] } }) }) },
      Tensor: class {},
    }
    const d = await createDetector({ modelPath: 'm', ort: ort as never, createWorker })
    expect((await d.detect(img)).score).toBe(0)
    expect(createWorker).not.toHaveBeenCalled()
  })
})

// --- Worker de verdade: empacota com o mesmo build.mjs do `npm run build` e roda um modelo ONNX mínimo ---

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const tmp = mkdtempSync(join(root, '.tmp-worker-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

const varint = (n: number): Buffer => {
  const out: number[] = []
  while (n > 127) {
    out.push((n & 127) | 128)
    n >>>= 7
  }
  out.push(n)
  return Buffer.from(out)
}
const field = (f: number, wire: number): Buffer => varint((f << 3) | wire)
const ld = (f: number, b: Buffer): Buffer => Buffer.concat([field(f, 2), varint(b.length), b])
const str = (f: number, s: string): Buffer => ld(f, Buffer.from(s))
const int = (f: number, n: number): Buffer => Buffer.concat([field(f, 0), varint(n)])
const tensor = (name: string, dims: number[], values: number[]): Buffer =>
  Buffer.concat([...dims.map((d) => int(1, d)), int(2, 1), str(8, name), ld(9, Buffer.from(Float32Array.from(values).buffer))])
const valueInfo = (name: string, dims: number[]): Buffer =>
  Buffer.concat([str(1, name), ld(2, ld(1, Buffer.concat([int(1, 1), ld(2, Buffer.concat(dims.map((d) => ld(1, int(1, d)))))])))])
const identity = (from: string, to: string): Buffer => Buffer.concat([str(1, from), str(2, to), str(4, 'Identity')])

/** Modelo que ignora a entrada e devolve 2 caixas (conf 0,4 e 0,3) nas saídas `boxes` e `confs`. */
function tinyModel(): Buffer {
  const graph = Buffer.concat([
    ld(1, identity('b0', 'boxes')),
    ld(1, identity('c0', 'confs')),
    str(2, 'g'),
    ld(5, tensor('b0', [1, 2, 1, 4], [0.1, 0.1, 0.3, 0.3, 0.6, 0.6, 0.9, 0.9])),
    ld(5, tensor('c0', [1, 2, 1], [0.4, 0.3])),
    ld(11, valueInfo('input', [1, 3, 416, 416])),
    ld(12, valueInfo('boxes', [1, 2, 1, 4])),
    ld(12, valueInfo('confs', [1, 2, 1])),
  ])
  return Buffer.concat([int(1, 8), str(2, 'teste'), ld(7, graph), ld(8, Buffer.concat([str(1, ''), int(2, 13)]))])
}

describe('detectorWorker.mjs empacotado', () => {
  it('npm run build gera o worker ao lado do agente e ele roda a inferência fora da thread principal', async () => {
    const out = join(tmp, 'dist')
    mkdirSync(out)
    execFileSync(process.execPath, [join(root, 'build.mjs')], { cwd: root, env: { ...process.env, OUT_DIR: out }, stdio: 'pipe' })
    const modelPath = join(tmp, 'tiny.onnx')
    writeFileSync(modelPath, tinyModel())
    const workerUrl = pathToFileURL(join(out, 'detectorWorker.mjs'))

    const d = await createDetector({ modelPath, threads: 1, workerUrl })
    try {
      const r = await d.detect(img)
      expect(r.score).toBeCloseTo(0.7, 5)
      expect(r.detections).toHaveLength(2)
      // vários frames seguidos (o buffer de entrada é reaproveitado dentro do worker)
      expect((await d.detect(img)).score).toBeCloseTo(0.7, 5)
    } finally {
      d.close()
    }
    await expect(d.detect(img)).rejects.toThrow()

    await expect(createDetector({ modelPath: join(tmp, 'nao-existe.onnx'), workerUrl })).rejects.toThrow()
  }, 60_000)
})
