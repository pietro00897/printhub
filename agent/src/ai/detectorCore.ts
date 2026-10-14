import { postprocess, type Detection } from './postprocess'
import { MODEL_SIZE, preprocess } from './preprocess'

/** Subconjunto do `onnxruntime-node` que usamos (permite injetar um falso nos testes). */
export interface OrtTensorLike {
  readonly data: ArrayLike<number>
  readonly dims: readonly number[]
}
export interface OrtSessionLike {
  readonly inputNames: readonly string[]
  readonly outputNames: readonly string[]
  run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensorLike>>
}
export interface OrtLike {
  InferenceSession: {
    create(path: string, options?: Record<string, unknown>): Promise<OrtSessionLike>
  }
  Tensor: new (type: 'float32', data: Float32Array, dims: number[]) => unknown
}

export interface DetectResult {
  /** min(1, Σ conf das detecções) */
  score: number
  detections: Detection[]
}

export interface Detector {
  detect(jpeg: Buffer): Promise<DetectResult>
  close(): void
}

export interface InlineDetectorOptions {
  modelPath: string
  threads?: number
  ort?: OrtLike
}

/** Pré-processamento + inferência na thread atual (o worker usa isto; os testes também). */
export async function createInlineDetector(opts: InlineDetectorOptions): Promise<Detector> {
  // Import dinâmico: se o binário nativo não carregar, só a IA fica indisponível (o agente sobe).
  const ort = opts.ort ?? ((await import('onnxruntime-node')) as unknown as OrtLike)
  const session = await ort.InferenceSession.create(opts.modelPath, {
    intraOpNumThreads: opts.threads ?? 2,
    graphOptimizationLevel: 'all',
  })
  const inputName = session.inputNames[0]
  if (!inputName) throw new Error('Modelo inválido: sem entrada')
  const boxesName = session.outputNames.includes('boxes') ? 'boxes' : session.outputNames[0]
  const confsName = session.outputNames.includes('confs') ? 'confs' : session.outputNames[1]
  if (!boxesName || !confsName) throw new Error('Modelo inválido: esperava as saídas boxes e confs')

  // Reaproveitado a cada frame (3·416·416 floats ≈ 2 MB).
  const input = new Float32Array(3 * MODEL_SIZE * MODEL_SIZE)

  return {
    async detect(jpeg) {
      preprocess(jpeg, MODEL_SIZE, input)
      const out = await session.run({ [inputName]: new ort.Tensor('float32', input, [1, 3, MODEL_SIZE, MODEL_SIZE]) })
      const boxes = out[boxesName]
      const confs = out[confsName]
      if (!boxes || !confs) throw new Error('Saída do modelo inesperada')
      const detections = postprocess(boxes.data, confs.data)
      let sum = 0
      for (const d of detections) sum += d.conf
      return { score: Math.min(1, sum), detections }
    },
    close() {
      const s = session as { release?: () => Promise<void> }
      void s.release?.().catch(() => {})
    },
  }
}
