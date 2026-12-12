import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { WatchFolderConfig } from '../config'
import type { Logger } from '../log'
import { describeLocalFolders, resolveRemoteFolders, type ActiveFolder, type ResolveEnv } from './remoteFolders'

export interface FolderSyncCloud {
  /** Lê `agents.watch_folders` da própria linha. `null` = padrão do agente; erro de rede lança. */
  fetchWatchFolders(): Promise<{ watchFolders: unknown | null; updatedAt: string | null }>
  publishWatchFoldersActive(active: ActiveFolder[], seenUpdatedAt?: string | null): Promise<void>
}

export interface FolderSyncFs {
  readFile(path: string): Promise<string>
  writeFile(path: string, data: string): Promise<void>
}

export interface FolderSyncDeps {
  /** O que vale sem a nuvem: `watchFolders` do agent.json ou o padrão da plataforma. */
  local: WatchFolderConfig[]
  cloud: FolderSyncCloud
  /** `<baseDir>/watch-folders.json` */
  cacheFile: string
  /** Troca o vigia atual pelo novo (para o antigo, cria e inicia o novo). */
  apply(folders: WatchFolderConfig[]): Promise<void>
  log: Pick<Logger, 'info' | 'warn' | 'error'>
  platform?: string
  env?: Record<string, string | undefined>
  home?: string
  fs?: FolderSyncFs
  exists?: (path: string) => boolean
  intervalMs?: number
}

export interface FolderSync {
  /** Uma checagem: lê a nuvem (ou o cache), reaplica só se mudou. Nunca lança. */
  tick(): Promise<void>
  start(): void
  /** Para o ciclo, espera a checagem em andamento e impede qualquer aplicação depois. */
  stop(): Promise<void>
}

const defaultFs: FolderSyncFs = {
  readFile: (p) => readFile(p, 'utf8'),
  writeFile: async (p, d) => {
    await mkdir(dirname(p), { recursive: true })
    await writeFile(p, d, 'utf8')
  },
}

export function createFolderSync(deps: FolderSyncDeps): FolderSync {
  const { cloud, log, cacheFile } = deps
  const fs = deps.fs ?? defaultFs
  const exists = deps.exists ?? existsSync
  const e: ResolveEnv = { platform: deps.platform ?? process.platform, env: deps.env ?? process.env, home: deps.home ?? process.env.USERPROFILE ?? process.env.HOME ?? '' }
  const intervalMs = deps.intervalMs ?? 60_000

  let timer: ReturnType<typeof setInterval> | null = null
  let running: Promise<void> | null = null
  let foldersKey: string | null = null
  let activeKey: string | null = null
  let publishedKey: string | null = null
  let netWarned = false
  let origin = ''
  let stopped = false
  /** `watch_folders_updated_at` já confirmado ao app (publicado junto de applied_at). */
  let confirmedAt = 0
  let lastApplyError: string | null = null

  async function readCache(): Promise<{ raw: unknown | null } | null> {
    try {
      const parsed = JSON.parse(await fs.readFile(cacheFile)) as { watchFolders?: unknown }
      return { raw: parsed.watchFolders ?? null }
    } catch {
      return null
    }
  }

  async function writeCache(raw: unknown | null): Promise<void> {
    try {
      await fs.writeFile(cacheFile, JSON.stringify({ watchFolders: raw }))
    } catch (err) {
      log.warn(`Não consegui guardar as pastas vigiadas da nuvem para uso sem internet: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  /** Nuvem não nula e válida > agent.json/padrão. Recusa inteira da nuvem = vale o local. */
  function decide(raw: unknown | null): { folders: WatchFolderConfig[]; active: ActiveFolder[]; messages: string[]; origin: string } {
    if (raw !== null && raw !== undefined) {
      const out = resolveRemoteFolders(raw, e)
      if (out.ok) return { ...out.value, origin: 'nuvem' }
      const local = describeLocalFolders(deps.local, e)
      return { folders: deps.local, active: local, messages: [`Pastas vigiadas da nuvem recusadas por inteiro: ${out.reason}. Vale a configuração local.`], origin: 'local' }
    }
    return { folders: deps.local, active: describeLocalFolders(deps.local, e), messages: [], origin: 'local' }
  }

  async function evaluate(raw: unknown | null, updatedAt: string | null): Promise<void> {
    const savedAt = updatedAt ? Date.parse(updatedAt) : Number.NaN
    const savedAfter = Number.isFinite(savedAt) && savedAt > confirmedAt
    const d = decide(raw)
    const active = d.active.map((a): ActiveFolder => {
      if (a.status === 'ok' && a.resolvedPath !== null && !exists(a.resolvedPath)) return { ...a, status: 'missing', message: 'a pasta ainda não existe neste computador' }
      return a
    })
    const fKey = JSON.stringify(d.folders)
    const aKey = JSON.stringify(active)
    const changedFolders = foldersKey !== fKey
    const changedActive = activeKey !== aKey

    if (changedFolders || changedActive || d.origin !== origin) {
      for (const m of d.messages) log.warn(m)
    }
    if (stopped) return
    if (changedFolders) {
      try {
        await deps.apply(d.folders)
        lastApplyError = null
        foldersKey = fKey
        log.info(`Pastas vigiadas aplicadas (origem: ${d.origin === 'nuvem' ? 'nuvem' : 'configuração local'}): ${d.folders.length} pasta(s).`)
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        if (msg !== lastApplyError) log.error(`Não consegui aplicar as pastas vigiadas: ${msg}`)
        lastApplyError = msg
        return
      }
    }
    origin = d.origin
    activeKey = aKey
    // O app grava updated_at a cada salvamento, mesmo com o mesmo conteúdo: republica para o pendente sair.
    if (changedFolders || publishedKey !== aKey || savedAfter) {
      try {
        await cloud.publishWatchFoldersActive(active, updatedAt)
        publishedKey = aKey
        if (savedAfter) confirmedAt = savedAt
      } catch (err) {
        log.warn(`Não consegui publicar as pastas vigiadas ativas: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }

  async function run(): Promise<void> {
    try {
      if (stopped) return
      let raw: unknown | null
      let updatedAt: string | null = null
      try {
        const got = await cloud.fetchWatchFolders()
        raw = got.watchFolders
        updatedAt = got.updatedAt
        if (netWarned) log.info('Voltei a ler as pastas vigiadas da nuvem.')
        netWarned = false
        await writeCache(raw)
      } catch (err) {
        if (!netWarned) {
          log.warn(`Não consegui ler as pastas vigiadas da nuvem; mantenho as atuais: ${err instanceof Error ? err.message : String(err)}`)
          netWarned = true
        }
        if (foldersKey !== null) return
        const cached = await readCache()
        if (!cached) return await evaluate(null, null)
        log.info('Sem internet: uso as pastas vigiadas guardadas da última vez.')
        raw = cached.raw
      }
      await evaluate(raw, updatedAt)
    } catch (err) {
      log.error(`Erro ao atualizar as pastas vigiadas: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  return {
    tick() {
      // Uma checagem por vez: a seguinte espera a anterior terminar.
      running = (running ?? Promise.resolve()).then(run)
      return running
    },
    start() {
      if (timer) return
      timer = setInterval(() => void this.tick(), intervalMs)
      timer.unref?.()
    },
    async stop() {
      stopped = true
      if (timer) clearInterval(timer)
      timer = null
      await (running ?? Promise.resolve()).catch(() => {})
    },
  }
}
