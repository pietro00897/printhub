import { execFile } from 'node:child_process'
import { access } from 'node:fs/promises'
import type { AgentConfig, SlicerKind } from '../config'
import type { Logger } from '../log'
import { presetNames, scanProfiles, type PresetNames, type Profiles } from './profiles'

export interface DetectDeps {
  exists(path: string): Promise<boolean>
  /** Resolve se o processo terminar com sucesso dentro do tempo; rejeita caso contrário. */
  execFile(file: string, args: string[], timeoutMs: number): Promise<void>
  scanProfiles(dir: string): Promise<Profiles>
  /** Verifica se o navegador abre (Amazon/Shopee). */
  browserCheck(): Promise<boolean>
  log: Pick<Logger, 'info' | 'warn'>
}

export interface Detected {
  capabilities: string[]
  presets: Partial<Record<SlicerKind, PresetNames>>
}

const HELP_TIMEOUT_MS = 20_000

export function createDetectDeps(
  log: Pick<Logger, 'info' | 'warn'>,
  browserCheck: () => Promise<boolean>,
): DetectDeps {
  return {
    exists: async (p) => {
      try {
        await access(p)
        return true
      } catch {
        return false
      }
    },
    execFile: (file, args, timeout) =>
      new Promise((resolve, reject) => {
        execFile(file, args, { timeout, windowsHide: true }, (err) => (err ? reject(err) : resolve()))
      }),
    scanProfiles: (dir) => scanProfiles(dir, undefined, log),
    browserCheck,
    log,
  }
}

export async function detectCapabilities(config: AgentConfig, deps: DetectDeps): Promise<Detected> {
  const capabilities: string[] = []
  const presets: Detected['presets'] = {}

  for (const kind of ['orca', 'orca-flashforge'] as const) {
    const s = config.slicers[kind]
    if (!s) continue
    if (!(await deps.exists(s.exe))) {
      deps.log.warn(`Fatiador ${kind} não encontrado em ${s.exe}.`)
      continue
    }
    try {
      await deps.execFile(s.exe, ['--help'], HELP_TIMEOUT_MS)
    } catch {
      deps.log.warn(`Fatiador ${kind} não respondeu ao --help.`)
      continue
    }
    capabilities.push(`slice:${kind}`, `slice-multi:${kind}`)
    presets[kind] = presetNames(await deps.scanProfiles(s.profilesDir))
  }

  if (config.market.amazon || config.market.shopee) {
    let ok = false
    try {
      ok = await deps.browserCheck()
    } catch {
      ok = false
    }
    if (ok) {
      if (config.market.amazon) capabilities.push('market:amazon')
      if (config.market.shopee) capabilities.push('market:shopee')
    } else {
      deps.log.warn(`O navegador (${config.market.browser}) não abriu: pesquisa de mercado indisponível.`)
    }
  }

  deps.log.info(`Capacidades: ${capabilities.join(', ') || 'nenhuma'}.`)
  return { capabilities, presets }
}
