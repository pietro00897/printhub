import type { SlicerKind } from '../config'

export interface SlicerArgs {
  exe: string
  input: string
  /** Caminho do JSON do perfil de impressora. */
  machine: string
  /** Caminho do JSON do perfil de processo. */
  process: string
  /** Caminhos dos JSON dos perfis de filamento. */
  filaments: string[]
  outDir: string
  outName: string
}

export interface SlicerCommand {
  file: string
  args: string[]
}

/**
 * Monta a linha de comando do fatiador. O Orca-Flashforge é um fork do OrcaSlicer e usa a mesma
 * CLI, mas a função continua separada por `kind` porque os flags mudam entre versões.
 */
export function slicerCommand(kind: SlicerKind, a: SlicerArgs): SlicerCommand {
  const args = [a.input, '--load-settings', `${a.machine};${a.process}`]
  if (a.filaments.length > 0) args.push('--load-filaments', a.filaments.join(';'))
  args.push('--slice', '0', '--export-3mf', a.outName, '--outputdir', a.outDir)
  switch (kind) {
    case 'orca':
    case 'orca-flashforge':
      return { file: a.exe, args }
  }
}
