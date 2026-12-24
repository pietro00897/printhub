import { defaultWatchFolders, type WatchFolderConfig, type WatchSource } from '../config'
import { expandEnv } from './watch'

/** Valida a lista de pastas vigiadas vinda da nuvem (`agents.watch_folders`). Módulo puro: nada de disco nem rede. */

export const MAX_REMOTE_FOLDERS = 20
export const MAX_REMOTE_PATH_CHARS = 500

/** Extensões fixas por fonte. Nada que venha da nuvem amplia esta lista (o campo `extensions` remoto é ignorado). */
export const FIXED_EXTENSIONS: Record<WatchSource, string[]> = {
  'flash-studio': ['.3mf'],
  orcaslicer: ['.gcode'],
  folder: ['.3mf', '.gcode', '.gx'],
}

const SOURCES = Object.keys(FIXED_EXTENSIONS) as WatchSource[]
// Intencional: o objetivo é justamente detectar caracteres de controle.
// oxlint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/

export interface ActiveFolder {
  /** Como veio (sem expandir). */
  path: string
  /** Depois de expandir `%VAR%` e `~`; null quando recusada antes disso. */
  resolvedPath: string | null
  source: string
  recursive: boolean
  extensions: string[]
  status: 'ok' | 'missing' | 'error'
  message?: string
}

export interface ResolveEnv {
  platform: string
  env: Record<string, string | undefined>
  home: string
}

export interface RemoteResolution {
  /** Pastas aceitas, prontas para o watcher. */
  folders: WatchFolderConfig[]
  /** Uma entrada por pasta da nuvem (aceitas e recusadas), na ordem; duplicadas ficam de fora. */
  active: ActiveFolder[]
  /** Recusas e avisos em pt-BR, uma linha cada (para o log). */
  messages: string[]
}

export type RemoteOutcome = { ok: true; value: RemoteResolution } | { ok: false; reason: string }

/** Problemas que independem de expandir variáveis; conferido antes e depois da expansão. */
function lexicalProblem(p: string): string | null {
  if (CONTROL.test(p)) return 'tem caracteres de controle'
  if (/^[\\/]{2}/.test(p)) return 'é caminho de rede (\\\\servidor ou //servidor), que não é aceito'
  if (p.split(/[\\/]/).includes('..')) return 'tem ".." no caminho'
  return null
}

function startsAllowed(p: string, platform: string): boolean {
  if (/^[A-Za-z]:[\\/]/.test(p)) return true
  if (/^%[^%\\/]+%([\\/]|$)/.test(p)) return true
  if (p === '~' || /^~[\\/]/.test(p)) return true
  return platform !== 'win32' && /^\/[^\\/]/.test(p)
}

function isAbsoluteLocal(p: string, platform: string): boolean {
  if (/^[A-Za-z]:[\\/]/.test(p)) return true
  return platform !== 'win32' && /^\/[^\\/]/.test(p)
}

function normalizeKey(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/\/+$/, '').toLowerCase()
}

/** Expande `~` e `%VAR%`. Devolve o caminho ou o motivo da recusa. */
function expand(path: string, e: ResolveEnv): { ok: true; value: string } | { ok: false; reason: string } {
  let p = path
  if (p === '~' || /^~[\\/]/.test(p)) {
    if (e.home === '') return { ok: false, reason: 'usa "~", mas não achei a pasta do usuário' }
    p = e.home + p.slice(1)
  }
  const out = expandEnv(p, e.env)
  if (out === null) return { ok: false, reason: 'usa uma variável de ambiente que não existe neste computador' }
  return { ok: true, value: out }
}

export function resolveRemoteFolders(raw: unknown, e: ResolveEnv): RemoteOutcome {
  if (!Array.isArray(raw)) return { ok: false, reason: 'a lista de pastas da nuvem não é uma lista' }
  if (raw.length > MAX_REMOTE_FOLDERS) {
    return { ok: false, reason: `a lista da nuvem tem ${raw.length} pastas, e o máximo é ${MAX_REMOTE_FOLDERS}` }
  }

  // O padrão do fatiador é o do Windows (onde ele roda); nas outras plataformas não há pasta padrão.
  const defaults = defaultWatchFolders(e.platform)
  const defaultsOf = (src: WatchSource): Array<{ keys: Set<string>; recursive: boolean }> =>
    defaults
      .filter((d) => d.source === src)
      .map((d) => {
        const keys = new Set([normalizeKey(d.path)])
        const x = expand(d.path, e)
        if (x.ok) keys.add(normalizeKey(x.value))
        return { keys, recursive: d.recursive }
      })

  const folders: WatchFolderConfig[] = []
  const active: ActiveFolder[] = []
  const messages: string[] = []
  const seen = new Set<string>()

  raw.forEach((entry, i) => {
    const label = `Pasta ${i + 1} da nuvem`
    const refuse = (path: string, source: string, reason: string): void => {
      active.push({ path, resolvedPath: null, source, recursive: false, extensions: [], status: 'error', message: reason })
      messages.push(`${label}${path ? ` (${path})` : ''} recusada: ${reason}.`)
    }

    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      refuse('', 'folder', 'o item não é um objeto')
      return
    }
    const o = entry as Record<string, unknown>
    const path = typeof o.path === 'string' ? o.path.trim() : ''
    const shown = typeof o.path === 'string' ? o.path.replace(CONTROL, '?').slice(0, MAX_REMOTE_PATH_CHARS) : ''

    if (typeof o.source !== 'string' || !SOURCES.includes(o.source as WatchSource)) {
      refuse(shown, typeof o.source === 'string' ? o.source : 'folder', `a fonte "${String(o.source)}" é desconhecida (use ${SOURCES.join(', ')})`)
      return
    }
    const source = o.source as WatchSource

    if (path === '') return refuse(shown, source, 'o caminho está vazio')
    if (path.length > MAX_REMOTE_PATH_CHARS) return refuse(shown, source, `o caminho passa de ${MAX_REMOTE_PATH_CHARS} caracteres`)
    const bad = lexicalProblem(path)
    if (bad) return refuse(shown, source, `o caminho ${bad}`)
    if (!startsAllowed(path, e.platform)) {
      return refuse(shown, source, 'o caminho precisa ser absoluto e local (como C:\\... ou começando com %VARIAVEL% ou ~)')
    }

    const x = expand(path, e)
    if (!x.ok) return refuse(shown, source, x.reason)
    const resolved = x.value
    const bad2 = lexicalProblem(resolved)
    if (bad2) return refuse(shown, source, `depois de expandir as variáveis, o caminho ${bad2}`)
    if (!isAbsoluteLocal(resolved, e.platform)) return refuse(shown, source, 'depois de expandir as variáveis, o caminho não é absoluto local')

    const key = normalizeKey(resolved)
    if (seen.has(key)) {
      messages.push(`${label} (${path}) repetida: ignorada.`)
      return
    }
    seen.add(key)

    // Recursivo só em pasta padrão do fatiador, ou quando marcado de forma explícita.
    const match = defaultsOf(source).find((d) => d.keys.has(normalizeKey(path)) || d.keys.has(key))
    const recursive = o.recursive === true ? true : o.recursive === false ? false : match ? match.recursive : false

    const logDir = source === 'flash-studio' ? (defaults.find((d) => d.source === 'flash-studio')?.logDir ?? null) : null
    const extensions = [...FIXED_EXTENSIONS[source]]
    folders.push({ path, source, recursive, extensions, logDir })
    active.push({ path, resolvedPath: resolved, source, recursive, extensions, status: 'ok' })
  })

  return { ok: true, value: { folders, active, messages } }
}

/** O que está ativo quando a config é a local (agent.json ou padrão): sem validação, é de quem instalou o agente. */
export function describeLocalFolders(folders: WatchFolderConfig[], e: ResolveEnv): ActiveFolder[] {
  return folders.map((f): ActiveFolder => {
    const x = expand(f.path, e)
    if (!x.ok) {
      return { path: f.path, resolvedPath: null, source: f.source, recursive: f.recursive, extensions: f.extensions, status: 'error', message: x.reason }
    }
    return { path: f.path, resolvedPath: x.value, source: f.source, recursive: f.recursive, extensions: f.extensions, status: 'ok' }
  })
}
