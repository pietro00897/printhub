import type { SlicerKind } from '../config'

export interface SlicerArgs {
  exe: string
  /** Um caminho, ou vários (trabalho da mesa: o mesmo caminho repetido por cópia). */
  input: string | string[]
  /** Caminho do JSON do perfil de impressora. */
  machine: string
  /** Caminho do JSON do perfil de processo. */
  process: string
  /** Caminhos dos JSON dos perfis de filamento. */
  filaments: string[]
  outDir: string
  outName: string
  /** Pasta de dados do Orca: o comando começa com `--datadir` (resolve o `inherits` dos perfis do usuário). */
  dataDir?: string | null
  /** Trabalho da mesa: arranjo automático com rotações. */
  table?: boolean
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
  const args = a.dataDir ? ['--datadir', a.dataDir] : []
  args.push(...(Array.isArray(a.input) ? a.input : [a.input]), '--load-settings', `${a.machine};${a.process}`)
  if (a.filaments.length > 0) args.push('--load-filaments', a.filaments.join(';'))
  args.push('--slice', '0', '--export-3mf', a.outName, '--outputdir', a.outDir)
  if (a.table) args.push('--arrange', '1', '--allow-rotations')
  switch (kind) {
    case 'orca':
    case 'orca-flashforge':
      return { file: a.exe, args }
  }
}
