import type { Logger } from '../log'
import type { Discovered } from './discover'
import type { PrinterDriver } from './driver'
import type { FilamentGrams } from './types'

export interface DiscoveringOptions {
  /** Hostname que o Moonraker informa; é com ele que a impressora é reencontrada. */
  hostname: string
  /** Primeira tentativa, antes de qualquer busca. */
  initialHost?: string | null
  make: (host: string) => PrinterDriver
  discover: (hostname: string) => Promise<Discovered | null>
  rediscoverMs?: number
  now?: () => number
  onHostChange?: (host: string) => void
  log?: Pick<Logger, 'info' | 'warn'>
}

const OFFLINE = 'Impressora sem resposta.'

/** Driver que acha a impressora pelo hostname e a reencontra quando o IP muda. */
export function createDiscoveringDriver(opts: DiscoveringOptions): PrinterDriver {
  const rediscoverMs = opts.rediscoverMs ?? 60_000
  const now = opts.now ?? Date.now
  let host: string | null = opts.initialHost || null
  let current: PrinterDriver | null = host ? opts.make(host) : null
  let lastRun = -Infinity
  let inflight: Promise<void> | null = null
  // um driver só para ler as capabilities: não faz requisição
  const capabilities = current ? current.capabilities : opts.make('').capabilities

  /** Busca a impressora; no máximo uma vez por `rediscoverMs`, e chamadas simultâneas dividem a mesma busca. */
  function rediscover(): Promise<void> {
    if (inflight) return inflight
    if (now() - lastRun < rediscoverMs) return Promise.resolve()
    lastRun = now()
    inflight = (async () => {
      let found: Discovered | null = null
      try {
        found = await opts.discover(opts.hostname)
      } catch (e) {
        opts.log?.warn(`Falha ao procurar a impressora ${opts.hostname}: ${e instanceof Error ? e.message : String(e)}`)
      }
      if (!found) return
      if (found.others.length > 0) {
        opts.log?.warn(`Mais de uma impressora com o hostname ${opts.hostname} na rede (${[found.host, ...found.others].join(', ')}); usando ${found.host}.`)
      }
      if (found.host === host) return
      host = found.host
      current = opts.make(found.host)
      opts.log?.info(`Impressora ${opts.hostname} encontrada em ${found.host}.`)
      opts.onHostChange?.(found.host)
    })().finally(() => {
      inflight = null
    })
    return inflight
  }

  function need(): PrinterDriver {
    if (!current) throw new Error(OFFLINE)
    return current
  }

  const driver: PrinterDriver = {
    capabilities,

    async status() {
      if (!current) {
        await rediscover()
        return need().status()
      }
      const before = host
      try {
        return await current.status()
      } catch (e) {
        if (!(e instanceof Error) || e.message !== OFFLINE) throw e
        await rediscover()
        if (host === before) throw e
        return need().status()
      }
    },

    snapshot: async () => (current ? current.snapshot() : null),
    pause: async () => need().pause(),
    resume: async () => need().resume(),
    cancel: async () => need().cancel(),
    upload: async (file, name, o) => need().upload(file, name, o),
    setTemp: async (target, celsius) => need().setTemp(target, celsius),
    setLight: async (on) => need().setLight(on),
    home: async (axes) => need().home(axes),
    jog: async (axis, mm) => need().jog(axis, mm),
    cameraStreamUrl: () => current?.cameraStreamUrl() ?? null,
    listFiles: async () => {
      if (!current) await rediscover()
      const d = need()
      if (!d.listFiles) throw new Error(OFFLINE)
      return d.listFiles()
    },
    fileMetadata: async (path) => (current?.fileMetadata ? current.fileMetadata(path) : null),
    downloadFile: async (path, maxBytes) => {
      const d = need()
      if (!d.downloadFile) throw new Error(OFFLINE)
      return d.downloadFile(path, maxBytes)
    },
    fileGrams: async (fileName): Promise<FilamentGrams[] | null> => (current ? current.fileGrams(fileName) : null),
  }
  return driver
}
