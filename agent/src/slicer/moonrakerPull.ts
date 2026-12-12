import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { PrinterDriver } from '../printers/driver'
import type { Logger } from '../log'
import { stripExtension } from './flashLog'
import { MAX_SLICED_BYTES, type IngestInput, type ProcessStatus } from './watch'

export interface PullPrinter {
  printerId: string
  /** Só o Moonraker tem `listFiles` e `downloadFile`; sem eles a impressora é ignorada. */
  driver: Pick<PrinterDriver, 'listFiles' | 'downloadFile'>
}

export interface PullFs {
  readFile(path: string): Promise<string>
  writeFile(path: string, data: string): Promise<void>
  mkdir(path: string): Promise<void>
}

export interface PullerDeps {
  printers: PullPrinter[]
  /** `<baseDir>/moonraker-pull.json`: o último `modified` visto por impressora. */
  stateFile: string
  ingest: (input: IngestInput) => Promise<ProcessStatus>
  log: Pick<Logger, 'info' | 'warn' | 'error'>
  fs?: PullFs
  now?: () => Date
  intervalMs?: number
  /** Na primeira vez de uma impressora, só vale o que é mais novo que isto (padrão 7 dias). */
  firstRunDays?: number
  /** Na primeira vez, no máximo estes arquivos, os mais novos (padrão 20). */
  firstRunMax?: number
  maxBytes?: number
}

export interface MoonrakerPuller {
  start(): void
  stop(): Promise<void>
  /** Uma rodada em todas as impressoras; nunca lança. */
  pullOnce(): Promise<void>
}

const DAY_S = 86400

const defaultFs: PullFs = {
  readFile: (p) => readFile(p, 'utf8'),
  writeFile: (p, d) => writeFile(p, d),
  mkdir: async (p) => {
    await mkdir(p, { recursive: true })
  },
}

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Quantas rodadas seguidas um mesmo arquivo pode falhar antes de o puxador desistir dele e seguir para os mais novos. */
const MAX_FILE_FAILURES = 3

/**
 * A cada 2 minutos, baixa da pasta de gcodes das impressoras Moonraker os arquivos novos e os entrega ao catálogo. Só leitura.
 * Não usa `fileMetadata` do Moonraker: os gramas e o tempo saem do parse do G-code baixado, então a API não é chamada à toa. */
export function createMoonrakerPuller(deps: PullerDeps): MoonrakerPuller {
  const fs = deps.fs ?? defaultFs
  const now = deps.now ?? (() => new Date())
  const intervalMs = deps.intervalMs ?? 120_000
  const firstRunS = (deps.firstRunDays ?? 7) * DAY_S
  const firstRunMax = deps.firstRunMax ?? 20
  const maxBytes = deps.maxBytes ?? MAX_SLICED_BYTES
  const { log } = deps

  let state: Record<string, number> | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  let running: Promise<void> | null = null
  let stopped = false
  /** Impressoras que já avisaram da falha atual (volta a avisar depois de uma rodada boa). */
  const warned = new Set<string>()

  async function loadState(): Promise<Record<string, number>> {
    if (state) return state
    state = {}
    try {
      const raw: unknown = JSON.parse(await fs.readFile(deps.stateFile))
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        for (const [k, v] of Object.entries(raw)) if (typeof v === 'number' && Number.isFinite(v)) state[k] = v
      }
    } catch {
      // sem arquivo ou ilegível: começa como a primeira vez
    }
    return state
  }

  async function saveState(): Promise<void> {
    try {
      await fs.mkdir(dirname(deps.stateFile))
      await fs.writeFile(deps.stateFile, JSON.stringify(state ?? {}))
    } catch (e) {
      log.warn(`Não consegui gravar o marcador de fatiados do Moonraker: ${errText(e)}`)
    }
  }

  function fail(p: PullPrinter, what: string, e: unknown): void {
    if (warned.has(p.printerId)) return
    warned.add(p.printerId)
    log.warn(`Fatiados do Moonraker (${p.printerId}): ${what} (${errText(e)}). Tento de novo na próxima rodada.`)
  }

  async function pullPrinter(p: PullPrinter): Promise<void> {
    const { listFiles, downloadFile } = p.driver
    if (!listFiles || !downloadFile) return
    const st = await loadState()
    const last = st[p.printerId]
    let list
    try {
      list = await listFiles.call(p.driver)
    } catch (e) {
      fail(p, 'não consegui listar os arquivos', e)
      return
    }
    const gcodes = list.filter((f) => f.path.toLowerCase().endsWith('.gcode'))
    const isFirst = last === undefined
    let todo = gcodes.filter((f) => f.modified > (isFirst ? now().getTime() / 1000 - firstRunS : last))
    todo.sort((a, b) => a.modified - b.modified)
    if (isFirst && todo.length > firstRunMax) todo = todo.slice(todo.length - firstRunMax)

    let cleanRound = true
    for (const f of todo) {
      if (stopped) return
      if (f.size > maxBytes) {
        log.warn(`${f.path} (${p.printerId}) tem ${(f.size / 1048576).toFixed(1).replace('.', ',')} MB, acima do limite de ${Math.round(maxBytes / 1048576)} MB do catálogo; não vou baixar`)
      } else {
        try {
          const buf = await downloadFile.call(p.driver, f.path, maxBytes)
          const name = f.path.split('/').pop() ?? f.path
          await deps.ingest({ buf, name, source: 'moonraker', projectName: stripExtension(name), printerModel: p.printerId })
        } catch (e) {
          const key = `fail:${p.printerId}|${f.path}|${f.modified}`
          const n = (st[key] ?? 0) + 1
          if (n < MAX_FILE_FAILURES) {
            st[key] = n
            await saveState()
            fail(p, `não consegui baixar ${f.path}`, e)
            cleanRound = false
            break
          }
          // falhou em todas as rodadas: desiste deste arquivo para não travar os mais novos
          delete st[key]
          log.warn(`Fatiados do Moonraker (${p.printerId}): desisti de ${f.path} depois de ${MAX_FILE_FAILURES} tentativas que falharam (${errText(e)}). Sigo com os próximos.`)
        }
      }
      delete st[`fail:${p.printerId}|${f.path}|${f.modified}`]
      st[p.printerId] = f.modified
      await saveState()
    }
    if (cleanRound) {
      warned.delete(p.printerId)
      // primeira vez: o que ficou de fora (velho demais ou além do limite) não volta a ser candidato
      if (isFirst && gcodes.length > 0) {
        st[p.printerId] = Math.max(st[p.printerId] ?? -Infinity, ...gcodes.map((f) => f.modified))
        await saveState()
      }
    }
  }

  async function round(): Promise<void> {
    for (const p of deps.printers) {
      if (stopped) return
      try {
        await pullPrinter(p)
      } catch (e) {
        fail(p, 'erro inesperado', e)
      }
    }
  }

  function pullOnce(): Promise<void> {
    if (!running) {
      running = round()
        .catch((e: unknown) => log.warn(`Erro ao puxar fatiados do Moonraker: ${errText(e)}`))
        .finally(() => {
          running = null
        })
    }
    return running
  }

  return {
    start() {
      stopped = false
      void pullOnce()
      timer = setInterval(() => void pullOnce(), intervalMs)
      timer.unref?.()
    },
    async stop() {
      stopped = true
      if (timer) clearInterval(timer)
      timer = null
      await (running ?? Promise.resolve())
    },
    pullOnce,
  }
}
