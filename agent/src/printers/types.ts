export type PrinterState = 'offline' | 'idle' | 'printing' | 'paused' | 'finished' | 'error'

export type Capability = 'pause' | 'upload' | 'temp' | 'light' | 'jog' | 'home' | 'homeAxes' | 'camera' | 'ifs'

export type Axis = 'x' | 'y' | 'z'

export interface PrinterStatus {
  state: PrinterState
  /** 0 a 1 */
  progress: number
  fileName: string | null
  elapsedS: number | null
  remainingS: number | null
  nozzle: number | null
  nozzleTarget: number | null
  bed: number | null
  bedTarget: number | null
  /** null quando a luz não é conhecida ou não existe */
  light: boolean | null
  message: string | null
}

export interface PrintOptions {
  /** Mapeamento de ferramentas para os slots da IFS (só Flashforge). */
  ifs?: { toolSlots: number[] }
}

export interface FilamentGrams {
  tool: number
  grams: number
}

/** Fim de uma impressão lido do histórico da própria impressora (hoje só o Moonraker). */
export interface FinishedJob {
  /** Id do trabalho na impressora (Moonraker `job_id`): chave única do histórico. */
  externalId: string
  result: 'completed' | 'cancelled' | 'error'
  fileName: string
  /** Gramas por ferramenta: gastas de verdade (cancelada/interrompida) ou do arquivo (concluída); null sem dados. */
  usedGrams: FilamentGrams[] | null
  /** Quanto foi impresso, 0 a 1; null sem dados. */
  progress: number | null
}

export type FetchFn = typeof fetch
