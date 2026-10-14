import { readdir, readFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import type { Logger } from '../log'

export interface Preset {
  name: string
  file: string
}

export interface Profiles {
  machine: Preset[]
  process: Preset[]
  filament: Preset[]
}

export type PresetNames = Record<keyof Profiles, string[]>

export interface ProfilesFs {
  readdir(path: string): Promise<string[]>
  readFile(path: string): Promise<string>
}

const defaultFs: ProfilesFs = { readdir: (p) => readdir(p), readFile: (p) => readFile(p, 'utf8') }

const KINDS = ['machine', 'process', 'filament'] as const

/** Lê `dir/{machine,process,filament}/*.json`. O nome vem do campo "name" ou do nome do arquivo. */
export async function scanProfiles(dir: string, fs: ProfilesFs = defaultFs, log?: Pick<Logger, 'warn'>): Promise<Profiles> {
  const out: Profiles = { machine: [], process: [], filament: [] }
  for (const kind of KINDS) {
    const sub = join(dir, kind)
    let files: string[]
    try {
      files = await fs.readdir(sub)
    } catch {
      continue
    }
    for (const f of files.filter((x) => extname(x).toLowerCase() === '.json').sort()) {
      const file = join(sub, f)
      try {
        const json: unknown = JSON.parse(await fs.readFile(file))
        if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new Error('não é um objeto')
        const n = (json as { name?: unknown }).name
        const name = typeof n === 'string' && n.trim() !== '' ? n : basename(f, extname(f))
        out[kind].push({ name, file })
      } catch {
        log?.warn(`Perfil ignorado (JSON inválido): ${file}`)
      }
    }
  }
  return out
}

export function presetNames(p: Profiles): PresetNames {
  return {
    machine: p.machine.map((x) => x.name),
    process: p.process.map((x) => x.name),
    filament: p.filament.map((x) => x.name),
  }
}

export function findPreset(list: Preset[], name: string): Preset {
  const found = list.find((p) => p.name === name)
  if (!found) throw new Error(`Perfil "${name}" não encontrado neste agente`)
  return found
}
