import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { win32 } from 'node:path'

export interface StartupFs {
  exists(path: string): Promise<boolean>
  writeFile(path: string, data: string): Promise<void>
  mkdir(path: string): Promise<void>
  remove(path: string): Promise<void>
}

export const defaultStartupFs: StartupFs = {
  exists: async (p) => {
    try {
      await readFile(p)
      return true
    } catch {
      return false
    }
  },
  writeFile: (p, d) => writeFile(p, d),
  mkdir: async (p) => {
    await mkdir(p, { recursive: true })
  },
  remove: (p) => rm(p, { force: true }),
}

export const STARTUP_FILE = 'PrintHub Agente.cmd'

/** `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup` */
export function startupDir(appData: string): string {
  return win32.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup')
}

/** Conteúdo do `.cmd` de inicialização: roda o agente sem janela (`--detach`), a partir da pasta do agente. Erros vão para o log. */
export function startupCmdContent(nodeExe: string, agentScript: string): string {
  const dir = win32.dirname(agentScript)
  return ['@echo off', `cd /d "${dir}"`, `"${nodeExe}" "${agentScript}" --detach`, ''].join('\r\n')
}

export interface StartupDeps {
  appData: string
  nodeExe: string
  agentScript: string
  fs?: StartupFs
}

export interface Startup {
  isEnabled(): Promise<boolean>
  enable(): Promise<void>
  disable(): Promise<void>
  /** Inverte o estado e retorna o novo. */
  toggle(): Promise<boolean>
}

export function createStartup(deps: StartupDeps): Startup {
  const fs = deps.fs ?? defaultStartupFs
  const dir = startupDir(deps.appData)
  const file = win32.join(dir, STARTUP_FILE)
  const api: Startup = {
    isEnabled: () => fs.exists(file),
    async enable() {
      await fs.mkdir(dir)
      await fs.writeFile(file, startupCmdContent(deps.nodeExe, deps.agentScript))
    },
    disable: () => fs.remove(file),
    async toggle() {
      if (await api.isEnabled()) {
        await api.disable()
        return false
      }
      await api.enable()
      return true
    },
  }
  return api
}
