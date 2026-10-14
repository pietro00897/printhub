export type Sensitivity = 'baixa' | 'media' | 'alta'

/** Limiar do score suavizado e quantos frames seguidos acima dele disparam o alerta (spec 2.2). */
export const SENSITIVITY: Record<Sensitivity, { threshold: number; frames: number }> = {
  baixa: { threshold: 0.55, frames: 3 },
  media: { threshold: 0.4, frames: 3 },
  alta: { threshold: 0.28, frames: 2 },
}

/** Os primeiros 90 s da impressão não geram alerta (aquecimento, primeira camada). */
export const WARMUP_MS = 90_000
export const EWMA_ALPHA = 0.3

export interface Scorer {
  /** `tMs`: tempo desde o início da impressão. */
  push(frameScore: number, tMs: number): { smoothed: number; trigger: boolean }
  /** "Está tudo bem": silencia até o score suavizado cair abaixo da metade do limiar. */
  ignore(): void
  reset(): void
  setSensitivity(s: Sensitivity): void
  readonly threshold: number
  readonly smoothed: number
  warming(tMs: number): boolean
}

export function createScorer(initial: Sensitivity = 'media', warmupMs: number = WARMUP_MS): Scorer {
  let sens = SENSITIVITY[initial]
  let smoothed = 0
  let seeded = false
  let streak = 0
  let silenced = false

  return {
    push(frameScore, tMs) {
      smoothed = seeded ? EWMA_ALPHA * frameScore + (1 - EWMA_ALPHA) * smoothed : frameScore
      seeded = true
      if (silenced && smoothed < sens.threshold / 2) silenced = false
      if (tMs < warmupMs) {
        streak = 0
        return { smoothed, trigger: false }
      }
      streak = smoothed >= sens.threshold ? streak + 1 : 0
      return { smoothed, trigger: !silenced && streak >= sens.frames }
    },
    ignore() {
      silenced = true
      streak = 0
    },
    reset() {
      smoothed = 0
      seeded = false
      streak = 0
      silenced = false
    },
    setSensitivity(s) {
      sens = SENSITIVITY[s]
    },
    get threshold() {
      return sens.threshold
    },
    get smoothed() {
      return smoothed
    },
    warming: (tMs) => tMs < warmupMs,
  }
}
