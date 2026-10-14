import { createInlineDetector, type Detector, type InlineDetectorOptions } from './detectorCore'
import type { Detection } from './postprocess'

export type WorkerRequest =
  | { type: 'init'; modelPath: string; threads?: number }
  | { type: 'detect'; id: number; jpeg: Uint8Array }

export type WorkerResponse =
  | { type: 'ready' }
  | { type: 'initError'; message: string }
  | { type: 'result'; id: number; score: number; detections: Detection[] }
  | { type: 'failure'; id: number; message: string }

export interface PortLike {
  on(event: 'message', cb: (msg: WorkerRequest) => void): unknown
  postMessage(msg: WorkerResponse): void
}

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Lado do worker: cria o detector no `init` e atende os `detect` um de cada vez. */
export function attachWorker(port: PortLike, create: (o: InlineDetectorOptions) => Promise<Detector> = createInlineDetector): void {
  let detector: Promise<Detector> | null = null
  let queue: Promise<unknown> = Promise.resolve()
  port.on('message', (m) => {
    if (m.type === 'init') {
      detector = create({ modelPath: m.modelPath, threads: m.threads })
      detector.then(
        () => port.postMessage({ type: 'ready' }),
        (e: unknown) => port.postMessage({ type: 'initError', message: msg(e) }),
      )
      return
    }
    const job = queue.then(async () => {
      try {
        if (!detector) throw new Error('Detector não iniciado')
        const d = await detector
        const r = await d.detect(Buffer.from(m.jpeg.buffer, m.jpeg.byteOffset, m.jpeg.byteLength))
        port.postMessage({ type: 'result', id: m.id, score: r.score, detections: r.detections })
      } catch (e) {
        port.postMessage({ type: 'failure', id: m.id, message: msg(e) })
      }
    })
    queue = job
  })
}
