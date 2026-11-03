import type { PrinterStatus } from './types'

export interface ExecutionIdentity {
  generation: number
  startedAt: number
  fileName: string
}

/** Um quantum de telemetria em segundos; quedas maiores tornam a identidade incerta. */
const ELAPSED_JITTER_S = 1

export function createExecutionTracker(now: () => number) {
  let generation = 0
  let identity: ExecutionIdentity | null = null
  let highWater: number | null = null

  function invalidate(): void {
    generation++
    identity = null
    highWater = null
  }

  function observe(status: PrinterStatus): ExecutionIdentity | null {
    if ((status.state !== 'printing' && status.state !== 'paused') || !status.fileName?.trim()) {
      if (identity) invalidate()
      return null
    }
    const elapsed = status.elapsedS !== null && Number.isFinite(status.elapsedS) && status.elapsedS >= 0 ? status.elapsedS : null
    const reset = elapsed !== null && highWater !== null && elapsed < highWater - ELAPSED_JITTER_S
    if (!identity || identity.fileName !== status.fileName || reset) {
      identity = { generation: ++generation, startedAt: now() - (elapsed ?? 0) * 1000, fileName: status.fileName }
      highWater = elapsed
    } else if (elapsed !== null) highWater = Math.max(highWater ?? elapsed, elapsed)
    return { ...identity }
  }

  return { observe, invalidate, current: (): ExecutionIdentity | null => identity ? { ...identity } : null }
}
