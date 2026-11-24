import type { Axis, Capability, FilamentGrams, FinishedJob, PrintOptions, PrinterStatus } from './types'

export interface PrinterDriver {
  readonly capabilities: readonly Capability[]
  status(): Promise<PrinterStatus>
  /** JPEG, ou null quando não há câmera/foto disponível. */
  snapshot(): Promise<Buffer | null>
  pause(): Promise<void>
  resume(): Promise<void>
  cancel(): Promise<void>
  /** Envia o arquivo e inicia a impressão. */
  upload(file: Buffer, name: string, opts: PrintOptions): Promise<void>
  setTemp(target: 'nozzle' | 'bed', celsius: number): Promise<void>
  setLight(on: boolean): Promise<void>
  home(axes: Axis[]): Promise<void>
  jog(axis: Axis, mm: number): Promise<void>
  /** URL do stream para a rede local, se existir. */
  cameraStreamUrl(): string | null
  /** Gramas por ferramenta de um arquivo já na impressora, quando disponível. */
  fileGrams(fileName: string): Promise<FilamentGrams[] | null>
  /** Opcional: o último trabalho do arquivo no histórico da impressora. null se não há, se ainda imprime ou se falhou. */
  finishedJob?(fileName: string | null): Promise<FinishedJob | null>
}
