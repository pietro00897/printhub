import { createHash } from 'node:crypto'
import { copyFile, mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { watch as fsWatchCb } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { parseSlicedFile } from '../../../app/src/parser/parseSlicedFile'
import type { ParsedSlice } from '../../../app/src/parser/types'
import type { Cloud, SlicedFileInsert } from '../cloud'
import type { CatalogSource, WatchFolderConfig } from '../config'
import type { Logger } from '../log'
import { decodeLog, parseFlashStudioLog, stripExtension, type FlashStudioLogInfo, type IfsSlot } from './flashLog'

export interface FileStat {
  size: number
  mtimeMs: number
  isDirectory: boolean
}

export interface WatchHandle {
  close(): void
}

export interface WatchFs {
  /** null quando não existe. */
  stat(path: string): Promise<FileStat | null>
  readdir(path: string): Promise<string[]>
  readFile(path: string): Promise<Buffer>
  copyFile(src: string, dest: string): Promise<void>
  rename(from: string, to: string): Promise<void>
  writeFile(path: string, data: string | Buffer): Promise<void>
  mkdir(path: string): Promise<void>
  rm(path: string): Promise<void>
  /** Últimos `bytes` do arquivo, como texto. */
  readTail(path: string, bytes: number): Promise<string>
  /** Pode lançar (pasta sumiu, sem suporte a `recursive`). `onError` avisa que o vigia morreu. */
  watch(path: string, recursive: boolean, onEvent: (relName: string | null) => void, onError: (e: Error) => void): WatchHandle
}

export const defaultWatchFs: WatchFs = {
  async stat(p) {
    try {
      const s = await stat(p)
      return { size: s.size, mtimeMs: s.mtimeMs, isDirectory: s.isDirectory() }
    } catch {
      return null
    }
  },
  readdir: (p) => readdir(p),
  readFile: (p) => readFile(p),
  copyFile: (a, b) => copyFile(a, b),
  rename: (a, b) => rename(a, b),
  writeFile: (p, d) => writeFile(p, d),
  mkdir: async (p) => {
    await mkdir(p, { recursive: true })
  },
  rm: (p) => rm(p, { force: true }),
  async readTail(p, bytes) {
    const fh = await open(p, 'r')
    try {
      const { size } = await fh.stat()
      const len = Math.min(size, bytes)
      const buf = Buffer.alloc(len)
      await fh.read(buf, 0, len, size - len)
      return decodeLog(buf)
    } finally {
      await fh.close()
    }
  },
  watch(p, recursive, onEvent, onError) {
    const w = fsWatchCb(p, { recursive, persistent: false }, (_ev, name) => onEvent(name === null ? null : String(name)))
    w.on('error', onError)
    return { close: () => w.close() }
  },
}

type CloudPart = Pick<Cloud, 'uploadSliced' | 'insertSlicedFile'>

export interface WatcherDeps {
  folders: WatchFolderConfig[]
  /** `<baseDir>/fatiados`: as cópias locais, o índice e os pendentes ficam aqui. */
  copyDir: string
  cloud: CloudPart
  log: Pick<Logger, 'info' | 'warn' | 'error'>
  env?: Record<string, string | undefined>
  fs?: WatchFs
  now?: () => Date
  sleep?: (ms: number) => Promise<void>
  parse?: (file: File) => Promise<ParsedSlice>
  /** Entre as duas leituras de tamanho/mtime. */
  settleMs?: number
  scanIntervalMs?: number
  /** Cópias já enviadas são apagadas depois disso. */
  retentionDays?: number
  /** Quantas vezes insistir num arquivo que ainda está crescendo, ao reagir a um evento. */
  maxSettleTries?: number
  /** Tamanho máximo aceito pelo catálogo (padrão: 50 MB). */
  maxBytes?: number
}

/** Um fatiado já em memória (vindo da pasta de gcodes de uma impressora, por exemplo), para entrar no catálogo. */
export interface IngestInput {
  buf: Buffer
  name: string
  source: CatalogSource
  projectName?: string | null
  printerModel?: string | null
}

export interface SlicedWatcher {
  /** Passa o arquivo pelo mesmo caminho das pastas (cópia local, leitura, índice, envio). Duplicata (mesmo sha256) é ignorada. */
  ingestBuffer(input: IngestInput): Promise<ProcessStatus>
  start(): void
  stop(): Promise<void>
  /** Uma varredura: abre vigias que faltam, processa arquivos, reenvia pendentes e limpa cópias velhas. */
  scan(): Promise<void>
  /** Espera o que estiver em andamento (para os testes). */
  idle(): Promise<void>
}

/** Limite do bucket `sliced-files` (50 MB). */
export const MAX_SLICED_BYTES = 52428800
const DAY_MS = 24 * 60 * 60 * 1000
const PARTIAL_SUFFIXES = ['.tmp', '.part', '.download', '.crdownload', '.partial', '~']
const MAX_DEPTH = 6
const LOG_TAIL_BYTES = 2 * 1024 * 1024

/** Troca `%VAR%` pelo valor do ambiente. Devolve null se alguma variável não existir. */
export function expandEnv(path: string, env: Record<string, string | undefined>): string | null {
  let missing = false
  const lower = new Map<string, string>()
  for (const [k, v] of Object.entries(env)) if (v !== undefined) lower.set(k.toLowerCase(), v)
  const out = path.replace(/%([^%]+)%/g, (_m, name: string) => {
    const v = env[name] ?? lower.get(name.toLowerCase())
    if (v === undefined || v === '') {
      missing = true
      return ''
    }
    return v
  })
  return missing ? null : out
}

/** Arquivo que vale ser catalogado: extensão da lista, sem sufixo de parcial. */
export function isCandidate(name: string, extensions: string[]): boolean {
  const lower = name.toLowerCase()
  if (PARTIAL_SUFFIXES.some((s) => lower.endsWith(s))) return false
  return extensions.includes(extname(lower))
}

const SOURCE_LABEL: Record<CatalogSource, string> = { 'flash-studio': 'Flash Studio', orcaslicer: 'OrcaSlicer', folder: 'pasta', moonraker: 'Moonraker' }

type RowBase = Omit<SlicedFileInsert, 'storage_path' | 'thumb_path'>

interface Entry {
  sha256: string
  ext: string
  hasThumb: boolean
  row: RowBase
  copiedAt: string
  sentAt: string | null
}

interface FolderState {
  cfg: WatchFolderConfig
  dir: string | null
  logDir: string | null
  handle: WatchHandle | null
  warned: boolean
}

export type ProcessStatus = 'processed' | 'duplicate' | 'unstable' | 'skipped' | 'gone' | 'ignored' | 'error'

function fmt(n: number, digits: number): string {
  return n.toFixed(digits).replace('.', ',')
}

export function createSlicedWatcher(deps: WatcherDeps): SlicedWatcher {
  const fs = deps.fs ?? defaultWatchFs
  const env = deps.env ?? process.env
  const now = deps.now ?? (() => new Date())
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const parse = deps.parse ?? parseSlicedFile
  const settleMs = deps.settleMs ?? 1500
  const scanIntervalMs = deps.scanIntervalMs ?? 30_000
  const retentionMs = (deps.retentionDays ?? 30) * DAY_MS
  const maxSettleTries = deps.maxSettleTries ?? 40
  const maxBytes = deps.maxBytes ?? MAX_SLICED_BYTES
  const { log, cloud, copyDir } = deps
  const indexPath = join(copyDir, 'index.json')

  const states: FolderState[] = deps.folders.map((cfg) => ({ cfg, dir: null, logDir: null, handle: null, warned: false }))
  /** path -> "tamanho:mtime" do que já foi tratado (evita recopiar o mesmo arquivo a cada varredura). */
  const done = new Map<string, string>()
  const inFlight = new Set<string>()
  const warnedPending = new Set<string>()
  let index: Record<string, Entry> | null = null
  let lock: Promise<unknown> = Promise.resolve()
  let timer: ReturnType<typeof setInterval> | null = null
  let stopped = false
  let scanning: Promise<void> | null = null
  let tmpCounter = 0
  let lastCleanup = 0
  const background = new Set<Promise<void>>()

  function exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = lock.then(fn, fn)
    lock = run.catch(() => {})
    return run
  }

  function errText(e: unknown): string {
    return e instanceof Error ? e.message : String(e)
  }

  async function loadIndex(): Promise<Record<string, Entry>> {
    if (index) return index
    try {
      const raw = JSON.parse((await fs.readFile(indexPath)).toString('utf8')) as { entries?: Record<string, Entry> }
      index = raw && typeof raw.entries === 'object' && raw.entries ? raw.entries : {}
    } catch {
      index = {}
    }
    return index
  }

  async function saveIndex(): Promise<void> {
    await fs.mkdir(copyDir)
    await fs.writeFile(indexPath, JSON.stringify({ entries: index ?? {} }, null, 1))
  }

  // ---- pastas e vigias -------------------------------------------------------------------------------------------

  function resolveState(s: FolderState): boolean {
    const dir = expandEnv(s.cfg.path, env)
    if (dir === null) {
      if (!s.warned) {
        s.warned = true
        log.warn(`Pasta de fatiados indisponível (variável de ambiente ausente em "${s.cfg.path}"). Ignorando essa pasta.`)
      }
      return false
    }
    s.dir = dir
    s.logDir = s.cfg.logDir === null ? null : expandEnv(s.cfg.logDir, env)
    return true
  }

  async function ensureWatching(s: FolderState): Promise<boolean> {
    if (!resolveState(s)) return false
    const dir = s.dir as string
    const st = await fs.stat(dir)
    if (stopped) return false
    if (!st || !st.isDirectory) {
      if (s.handle) {
        s.handle.close()
        s.handle = null
      }
      if (!s.warned) {
        s.warned = true
        log.warn(`Pasta de fatiados ainda não existe: ${dir}. Vou vigiar assim que ela aparecer.`)
      }
      return false
    }
    if (s.warned && !s.handle) log.info(`Pasta de fatiados apareceu: ${dir}.`)
    s.warned = false
    if (!s.handle) {
      try {
        s.handle = fs.watch(
          dir,
          s.cfg.recursive,
          (rel) => onEvent(s, rel),
          (e) => {
            log.warn(`O vigia da pasta ${dir} parou (${e.message}). Vou tentar de novo na próxima varredura.`)
            s.handle?.close()
            s.handle = null
          },
        )
        log.info(`Vigiando ${dir}${s.cfg.recursive ? ' (com subpastas)' : ''}.`)
      } catch (e) {
        s.handle = null
        log.warn(`Não consegui vigiar ${dir} em tempo real (${errText(e)}). A varredura periódica cobre.`)
      }
    }
    return true
  }

  function onEvent(s: FolderState, rel: string | null): void {
    if (stopped || !rel || !s.dir) return
    const name = basename(rel)
    if (!isCandidate(name, s.cfg.extensions)) return
    const path = join(s.dir, rel)
    if (inFlight.has(path)) return
    const p = ingestWithRetry(s, path).catch((e: unknown) => log.warn(`Erro ao tratar ${name}: ${errText(e)}`))
    const tracked: Promise<void> = p.finally(() => background.delete(tracked))
    background.add(tracked)
  }

  async function ingestWithRetry(s: FolderState, path: string): Promise<void> {
    for (let i = 0; i < maxSettleTries && !stopped; i++) {
      const status = await processPath(s, path)
      if (status !== 'unstable') return
    }
  }

  // ---- processamento de um arquivo -------------------------------------------------------------------------------

  async function listFiles(s: FolderState): Promise<string[]> {
    const out: string[] = []
    async function walk(dir: string, depth: number): Promise<void> {
      let names: string[]
      try {
        names = await fs.readdir(dir)
      } catch {
        return
      }
      for (const n of names) {
        const full = join(dir, n)
        if (isCandidate(n, s.cfg.extensions)) {
          out.push(full)
        } else if (s.cfg.recursive && depth < MAX_DEPTH) {
          const st = await fs.stat(full)
          if (st?.isDirectory) await walk(full, depth + 1)
        }
      }
    }
    await walk(s.dir as string, 0)
    return out
  }

  async function processPath(s: FolderState, path: string): Promise<ProcessStatus> {
    if (inFlight.has(path)) return 'skipped'
    inFlight.add(path)
    try {
      const name = basename(path)
      if (!isCandidate(name, s.cfg.extensions)) return 'ignored'
      const s1 = await fs.stat(path)
      if (!s1) return 'gone'
      if (s1.isDirectory) return 'ignored'
      const sig1 = `${s1.size}:${s1.mtimeMs}`
      if (done.get(path) === sig1) return 'skipped'
      await sleep(settleMs)
      const s2 = await fs.stat(path)
      if (!s2) return 'gone'
      if (s2.size <= 0 || s2.size !== s1.size || s2.mtimeMs !== s1.mtimeMs) return 'unstable'
      const status = await exclusive(() => ingest(s, path, name))
      if (status !== 'gone') done.set(path, sig1)
      return status
    } catch (e) {
      log.warn(`Erro ao tratar ${basename(path)}: ${errText(e)}`)
      return 'error'
    } finally {
      inFlight.delete(path)
    }
  }

  async function readLogInfo(s: FolderState, pid: string | null): Promise<FlashStudioLogInfo | null> {
    if (!s.logDir) return null
    try {
      const names = (await fs.readdir(s.logDir)).filter((n) => /^debug_.*\.log\.0$/i.test(n))
      if (names.length === 0) return null
      let chosen: string | undefined = pid ? names.find((n) => n.endsWith(`_${pid}.log.0`)) : undefined
      if (!chosen) {
        let best = -1
        for (const n of names) {
          const st = await fs.stat(join(s.logDir, n))
          if (st && st.mtimeMs > best) {
            best = st.mtimeMs
            chosen = n
          }
        }
      }
      if (!chosen) return null
      const text = await fs.readTail(join(s.logDir, chosen), LOG_TAIL_BYTES)
      return parseFlashStudioLog(text, pid ?? undefined)
    } catch (e) {
      log.warn(`Não consegui ler o log do Flash Studio (${errText(e)}). Sigo sem o nome do projeto.`)
      return null
    }
  }

  async function ingest(s: FolderState, path: string, name: string): Promise<ProcessStatus> {
    await loadIndex()
    await fs.mkdir(copyDir)
    // 1. copiar NA HORA (o Flash Studio apaga/sobrescreve no próximo envio)
    const tmp = join(copyDir, `.copiando-${process.pid}-${++tmpCounter}`)
    try {
      await fs.copyFile(path, tmp)
    } catch {
      log.warn(`O arquivo ${name} sumiu antes da cópia. Sigo em frente.`)
      await fs.rm(tmp).catch(() => {})
      return 'gone'
    }
    const copied = await fs.stat(tmp)
    if (copied && copied.size > maxBytes) {
      await fs.rm(tmp).catch(() => {})
      log.warn(`${name} tem ${fmt(copied.size / 1048576, 1)} MB, acima do limite de ${fmt(maxBytes / 1048576, 0)} MB do catálogo; não vou enviar`)
      return 'ignored'
    }
    let buf: Buffer
    let sha: string
    try {
      buf = await fs.readFile(tmp)
      sha = createHash('sha256').update(buf).digest('hex')
    } catch (e) {
      await fs.rm(tmp).catch(() => {})
      throw e
    }
    return commit({ buf, name, source: s.cfg.source }, sha, { tmp, flash: { s, path } })
  }

  /** Daqui em diante é igual para o arquivo em disco e para o que chega em memória. */
  async function commit(
    input: IngestInput,
    sha: string,
    where: { tmp?: string; flash?: { s: FolderState; path: string } },
  ): Promise<ProcessStatus> {
    const { buf, name } = input
    const idx = await loadIndex()
    const ext = extname(name).toLowerCase()
    if (idx[sha]) {
      if (where.tmp) await fs.rm(where.tmp).catch(() => {})
      return 'duplicate'
    }
    const final = join(copyDir, `${sha}${ext}`)
    if (where.tmp) await fs.rename(where.tmp, final)
    else await fs.writeFile(final, buf)

    // 2. miniatura e log (só Flash Studio)
    let hasThumb = false
    let info: FlashStudioLogInfo | null = null
    if (where.flash && input.source === 'flash-studio') {
      const { s, path } = where.flash
      const stem = stripExtension(name)
      try {
        await fs.copyFile(join(dirname(path), `${stem}.png`), join(copyDir, `${sha}.png`))
        hasThumb = true
      } catch {
        // sem miniatura
      }
      info = await readLogInfo(s, /^\d+$/.test(stem) ? stem : null)
    }

    // 3. ler com o parser do app, sobre a cópia
    let parsed: ParsedSlice
    try {
      parsed = await parse(new File([new Uint8Array(buf)], name))
    } catch {
      parsed = { materials: [], warnings: ['corrupt-file'] }
    }
    if (parsed.materials.length === 0 && parsed.warnings.some((w) => ['not-sliced', 'corrupt-file', 'unsupported-format'].includes(w))) {
      log.info(`${name} não parece um arquivo fatiado (${parsed.warnings.join(', ')}). Não entra no catálogo.`)
      await fs.rm(final).catch(() => {})
      if (hasThumb) await fs.rm(join(copyDir, `${sha}.png`)).catch(() => {})
      return 'ignored'
    }

    const projectName =
      input.projectName !== undefined
        ? input.projectName
        : input.source === 'flash-studio'
          ? (info?.gcodeDstName ? stripExtension(info.gcodeDstName) : (info?.projectName ?? null))
          : null
    const slots: IfsSlot[] = info?.slots ?? []
    const entry: Entry = {
      sha256: sha,
      ext,
      hasThumb,
      copiedAt: now().toISOString(),
      sentAt: null,
      row: {
        source: input.source,
        file_name: name,
        project_name: projectName,
        materials: parsed.materials,
        hours: parsed.hours ?? null,
        printer_model: input.printerModel ?? parsed.printerModel ?? null,
        ifs_slots: slots.length > 0 ? slots : null,
        warnings: parsed.warnings,
        sha256: sha,
        size_bytes: buf.length,
      },
    }
    idx[sha] = entry
    await saveIndex()

    // 4. enviar (falha vira pendente)
    const sent = await send(entry, buf)
    const grams = parsed.materials.reduce((t, m) => t + (m.grams ?? 0), 0)
    const bits = [SOURCE_LABEL[input.source]]
    if (projectName) bits.push(`projeto ${projectName}`)
    if (grams > 0) bits.push(`${fmt(grams, 1)} g`)
    if (parsed.hours !== undefined) bits.push(`${fmt(parsed.hours, 2)} h`)
    log.info(`Fatiado novo: ${name} (${bits.join(', ')}) ${sent ? 'enviado ao catálogo' : 'guardado; envio pendente'}`)
    return 'processed'
  }

  async function ingestBuffer(input: IngestInput): Promise<ProcessStatus> {
    return exclusive(async () => {
      if (input.buf.length > maxBytes) {
        log.warn(`${input.name} tem ${fmt(input.buf.length / 1048576, 1)} MB, acima do limite de ${fmt(maxBytes / 1048576, 0)} MB do catálogo; não vou enviar`)
        return 'ignored'
      }
      await loadIndex()
      await fs.mkdir(copyDir)
      return commit(input, createHash('sha256').update(input.buf).digest('hex'), {})
    })
  }

  // ---- envio e pendentes -----------------------------------------------------------------------------------------

  async function send(entry: Entry, data?: Buffer): Promise<boolean> {
    const base = join(copyDir, `${entry.sha256}${entry.ext}`)
    try {
      const buf = data ?? (await fs.readFile(base))
      const storagePath = await cloud.uploadSliced(`${entry.sha256}${entry.ext}`, buf, 'application/octet-stream')
      let thumbPath: string | null = null
      if (entry.hasThumb) {
        try {
          thumbPath = await cloud.uploadSliced(`${entry.sha256}.png`, await fs.readFile(join(copyDir, `${entry.sha256}.png`)), 'image/png')
        } catch (e) {
          log.warn(`Não consegui enviar a miniatura de ${entry.row.file_name}: ${errText(e)}`)
        }
      }
      // false = já estava catalogado (outro agente ou envio anterior): ok
      await cloud.insertSlicedFile({ ...entry.row, storage_path: storagePath, thumb_path: thumbPath })
      entry.sentAt = now().toISOString()
      warnedPending.delete(entry.sha256)
      await saveIndex()
      return true
    } catch (e) {
      if (!warnedPending.has(entry.sha256)) {
        warnedPending.add(entry.sha256)
        log.warn(`Não consegui enviar ${entry.row.file_name} ao catálogo (${errText(e)}). Tento de novo na próxima varredura.`)
      }
      return false
    }
  }

  async function retryPending(): Promise<void> {
    const idx = await loadIndex()
    for (const entry of Object.values(idx)) {
      if (stopped) return
      if (entry.sentAt !== null) continue
      if (entry.row.size_bytes > maxBytes) {
        log.warn(`${entry.row.file_name} tem ${fmt(entry.row.size_bytes / 1048576, 1)} MB, acima do limite de ${fmt(maxBytes / 1048576, 0)} MB do catálogo; não vou enviar`)
        await fs.rm(join(copyDir, `${entry.sha256}${entry.ext}`)).catch(() => {})
        delete idx[entry.sha256]
        await saveIndex()
        continue
      }
      const present = await fs.stat(join(copyDir, `${entry.sha256}${entry.ext}`))
      if (!present) {
        log.warn(`A cópia local de ${entry.row.file_name} sumiu antes do envio. Descartando o pendente.`)
        delete idx[entry.sha256]
        await saveIndex()
        continue
      }
      if (await send(entry)) log.info(`Pendente enviado ao catálogo: ${entry.row.file_name}`)
    }
  }

  async function cleanup(): Promise<void> {
    const idx = await loadIndex()
    const limit = now().getTime() - retentionMs
    let changed = false
    for (const entry of Object.values(idx)) {
      if (entry.sentAt === null || new Date(entry.sentAt).getTime() > limit) continue
      await fs.rm(join(copyDir, `${entry.sha256}${entry.ext}`)).catch(() => {})
      if (entry.hasThumb) await fs.rm(join(copyDir, `${entry.sha256}.png`)).catch(() => {})
      delete idx[entry.sha256]
      changed = true
    }
    if (changed) await saveIndex()
  }

  // ---- varredura -------------------------------------------------------------------------------------------------

  async function doScan(): Promise<void> {
    for (const s of states) {
      if (stopped) return
      try {
        if (!(await ensureWatching(s))) continue
        for (const path of await listFiles(s)) {
          if (stopped) return
          await processPath(s, path)
        }
      } catch (e) {
        log.warn(`Erro ao varrer ${s.cfg.path}: ${errText(e)}`)
      }
    }
    try {
      await exclusive(retryPending)
      if (now().getTime() - lastCleanup > 60 * 60 * 1000) {
        lastCleanup = now().getTime()
        await exclusive(cleanup)
      }
    } catch (e) {
      log.warn(`Erro ao reenviar pendentes ou limpar cópias: ${errText(e)}`)
    }
  }

  function scan(): Promise<void> {
    if (!scanning) {
      scanning = doScan()
        .catch((e: unknown) => log.warn(`Erro na varredura de fatiados: ${errText(e)}`))
        .finally(() => {
          scanning = null
        })
    }
    return scanning
  }

  const api: SlicedWatcher = {
    ingestBuffer,
    start() {
      stopped = false
      void scan()
      timer = setInterval(() => void scan(), scanIntervalMs)
      timer.unref?.()
    },
    async stop() {
      stopped = true
      if (timer) clearInterval(timer)
      timer = null
      for (const s of states) {
        s.handle?.close()
        s.handle = null
      }
      await api.idle()
    },
    scan,
    async idle() {
      await Promise.allSettled([...background, scanning ?? Promise.resolve(), lock])
    },
  }
  return api
}
