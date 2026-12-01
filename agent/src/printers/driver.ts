import type { Axis, Capability, FilamentGrams, FinishedJob, PrintOptions, PrinterStatus } from './types'

/** Arquivo da pasta de gcodes da impressora (Moonraker `/server/files/list`). */
export interface RemoteFile {
  /** Relativo à raiz `gcodes`, com `/`. */
  path: string
  /** Segundos Unix (com fração). */
  modified: number
  size: number
}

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
  /** Opcional (só Moonraker, só leitura): arquivos da pasta de gcodes da impressora. */
  listFiles?(): Promise<RemoteFile[]>
  /** Opcional (só Moonraker): metadados do arquivo (`result` do Moonraker), ou null se não há. */
  fileMetadata?(path: string): Promise<Record<string, unknown> | null>
  /** Opcional (só Moonraker): baixa o arquivo; recusa o que passa de `maxBytes` (padrão 50 MB). */
  downloadFile?(path: string, maxBytes?: number): Promise<Buffer>
}
