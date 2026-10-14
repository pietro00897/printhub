import { createInlineDetector, type DetectResult, type Detector, type OrtLike } from './detectorCore'
import type { WorkerRequest, WorkerResponse } from './workerProtocol'

export type { DetectResult, Detector, OrtLike, OrtSessionLike, OrtTensorLike } from './detectorCore'

/** O que usamos do `Worker` (permite um falso nos testes). */
export interface WorkerLike {
  postMessage(msg: WorkerRequest): void
  on(event: 'message', cb: (msg: WorkerResponse) => void): unknown
  on(event: 'error', cb: (err: Error) => void): unknown
  on(event: 'exit', cb: (code: number) => void): unknown
  terminate(): Promise<number> | void
}

export interface CreateDetectorOptions {
  modelPath: string
  threads?: number
  /**
   * Roda tudo na thread atual (testes). Sem isto, decodificar o JPEG e inferir acontecem num `worker_threads`,
   * para não travar o ciclo principal do agente (monitor, jobs, bandeja).
   */
  inline?: boolean
  /** Runtime falso: só vale na thread atual, então implica `inline`. */
  ort?: OrtLike
  /** Arquivo do worker. Padrão: `detectorWorker.mjs` ao lado do `agent.mjs` empacotado. */
  workerUrl?: URL
  createWorker?: () => WorkerLike
}

export async function createDetector(opts: CreateDetectorOptions): Promise<Detector> {
  if (opts.inline || opts.ort) return createInlineDetector(opts)
  return createWorkerDetector(opts)
}

async function defaultWorker(url: URL): Promise<WorkerLike> {
  // Import dinâmico: só quem usa o worker paga.
  const { Worker: W } = await import('node:worker_threads')
  return new W(url) as unknown as WorkerLike
}

async function createWorkerDetector(opts: CreateDetectorOptions): Promise<Detector> {
  const worker = opts.createWorker
    ? opts.createWorker()
    : await defaultWorker(opts.workerUrl ?? new URL('./detectorWorker.mjs', import.meta.url))
  const pending = new Map<number, { resolve: (r: DetectResult) => void; reject: (e: Error) => void }>()
  let nextId = 1
  let dead: Error | null = null
  let settleInit: { resolve: () => void; reject: (e: Error) => void } | null = null

  const fail = (e: Error): void => {
    dead ??= e
    settleInit?.reject(e)
    settleInit = null
    for (const p of pending.values()) p.reject(e)
    pending.clear()
  }

  worker.on('message', (m) => {
    if (m.type === 'ready') {
      settleInit?.resolve()
      settleInit = null
    } else if (m.type === 'initError') {
      fail(new Error(m.message))
    } else if (m.type === 'result') {
      const p = pending.get(m.id)
      pending.delete(m.id)
      p?.resolve({ score: m.score, detections: m.detections })
    } else if (m.type === 'failure') {
      const p = pending.get(m.id)
      pending.delete(m.id)
      p?.reject(new Error(m.message))
    }
  })
  worker.on('error', (e) => fail(e instanceof Error ? e : new Error(String(e))))
  worker.on('exit', (code) => fail(new Error(`O processo da IA encerrou (código ${code})`)))

  try {
    await new Promise<void>((resolve, reject) => {
      settleInit = { resolve, reject }
      worker.postMessage({ type: 'init', modelPath: opts.modelPath, threads: opts.threads })
    })
  } catch (e) {
    void worker.terminate()
    throw e
  }

  return {
    detect(jpeg) {
      if (dead) return Promise.reject(dead)
      const id = nextId++
      return new Promise<DetectResult>((resolve, reject) => {
        pending.set(id, { resolve, reject })
        worker.postMessage({ type: 'detect', id, jpeg })
      })
    },
    close() {
      fail(new Error('Detector encerrado'))
      void worker.terminate()
    },
  }
}
