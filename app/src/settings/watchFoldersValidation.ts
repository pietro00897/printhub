import type { WatchFolder, WatchSource } from '../domain/types'

/** Mesmas regras do agente (agent/src/slicer/remoteFolders.ts), conferidas antes de salvar. */

export const MAX_FOLDERS = 20
export const MAX_PATH_CHARS = 500

export const MSG = {
  empty: 'Informe o caminho da pasta.',
  relative: 'Use o caminho completo, como C:\\Pasta ou %TEMP%\\pasta.',
  network: 'Pasta de rede não é aceita. Use uma pasta do próprio notebook.',
  dotdot: 'Não use .. no caminho. Escreva o caminho completo da pasta.',
  control: 'O caminho tem caracteres inválidos.',
  tooLong: `Caminho longo demais (máx. ${MAX_PATH_CHARS} caracteres).`,
  duplicate: 'Esta pasta já está na lista.',
  tooMany: `Use no máximo ${MAX_FOLDERS} pastas.`,
} as const

// Intencional: o objetivo é justamente detectar caracteres de controle.
// oxlint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/

/** Mensagem do primeiro problema do caminho, ou null. Não confere duplicados. */
export function validatePath(raw: string, platform = 'win32'): string | null {
  const p = raw.trim()
  if (p === '') return MSG.empty
  if (CONTROL.test(p)) return MSG.control
  if (/^[\\/]{2}/.test(p)) return MSG.network
  if (p.split(/[\\/]/).includes('..')) return MSG.dotdot
  const ok =
    /^[A-Za-z]:[\\/]/.test(p) ||
    /^%[^%\\/]+%([\\/]|$)/.test(p) ||
    p === '~' || /^~[\\/]/.test(p) ||
    (platform !== 'win32' && /^\/[^\\/]/.test(p))
  if (!ok) return MSG.relative
  if (p.length > MAX_PATH_CHARS) return MSG.tooLong
  return null
}

/** Chave para comparar pastas: sem espaços nas pontas, / = \, sem barra final, sem diferenciar caixa. */
export function folderKey(raw: string): string {
  return raw.trim().replace(/\//g, '\\').replace(/\\{2,}/g, '\\').replace(/\\+$/, '').toLowerCase()
}

/** Um erro (ou null) por pasta, na ordem; a 2ª ocorrência em diante de uma pasta é duplicada. */
export function validateFolders(folders: Array<Pick<WatchFolder, 'path'>>, platform = 'win32'): Array<string | null> {
  const seen = new Set<string>()
  return folders.map((f) => {
    const own = validatePath(f.path, platform)
    if (own) return own
    const key = folderKey(f.path)
    if (seen.has(key)) return MSG.duplicate
    seen.add(key)
    return null
  })
}

export const SOURCE_EXTENSIONS: Record<WatchSource, string[]> = {
  'flash-studio': ['.3mf'],
  orcaslicer: ['.gcode'],
  folder: ['.3mf', '.gcode', '.gx'],
}

export const SOURCE_LABEL: Record<WatchSource, string> = {
  'flash-studio': 'Flash Studio',
  orcaslicer: 'OrcaSlicer',
  folder: 'Pasta comum',
}

/** ".3mf", ".gcode" ou ".3mf, .gcode e .gx". */
export function extensionsText(exts: string[]): string {
  if (exts.length <= 1) return exts[0] ?? ''
  return `${exts.slice(0, -1).join(', ')} e ${exts[exts.length - 1]}`
}

export function defaultFolders(platform: string): WatchFolder[] {
  if (platform !== 'win32') return []
  return [
    { path: String.raw`%TEMP%\orca-flashforge\slice`, source: 'flash-studio', recursive: false },
    { path: String.raw`%TEMP%\orcaslicer_model`, source: 'orcaslicer', recursive: true },
  ]
}
