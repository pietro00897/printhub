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

export type FetchFn = typeof fetch
