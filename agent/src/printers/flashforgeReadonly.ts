import type { PrinterDriver } from './driver'
import { mapTcpState, parseM105, parseM119, parseM27, queryTcp } from './flashforgeTcp'
import { readMjpegFrame } from './mjpeg'
import type { Capability, FetchFn, PrinterStatus } from './types'

/**
 * Driver da Flashforge AD5X só leitura: status pelo canal TCP 8899 (M119, M27, M105, sem modo LAN)
 * e câmera MJPEG na 8080. Não controla nada: tudo o que muda a impressora lança erro.
 */
export interface FlashforgeReadonlyOptions {
  host: string
  cameraPort?: number
  tcpPort?: number
  /** Prazo de cada consulta TCP (o Wi-Fi da impressora é lento). */
  timeoutMs?: number
  snapshotTimeoutMs?: number
  /** Intervalo mínimo entre consultas à impressora (cada status abre 3 conexões na 8899); no meio disso devolve o último status. */
  minIntervalMs?: number
  fetch?: FetchFn
  /** Injetável nos testes; o padrão é `queryTcp` (lista branca de comandos de leitura). */
  now?: () => number
  query?: (cmd: string) => Promise<string>
}

const READONLY = 'A AD5X está em modo só leitura no PrintHub.'

export function createFlashforgeReadonlyDriver(opts: FlashforgeReadonlyOptions): PrinterDriver {
  const doFetch: FetchFn = opts.fetch ?? fetch
  const streamUrl = `http://${opts.host.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '')}:${opts.cameraPort ?? 8080}/?action=stream`
  const snapshotTimeoutMs = opts.snapshotTimeoutMs ?? 5_000
  const query = opts.query ?? ((cmd: string) => queryTcp(opts.host, cmd, { port: opts.tcpPort, timeoutMs: opts.timeoutMs }))
  const capabilities: Capability[] = ['camera']
  const minIntervalMs = opts.minIntervalMs ?? 5_000
  const now = opts.now ?? Date.now
  let cached: { at: number; promise: Promise<PrinterStatus> } | null = null
  const refuse = (): Promise<never> => Promise.reject(new Error(READONLY))

  async function readStatus(): Promise<PrinterStatus> {
    // em série, nunca em paralelo: o firmware aceita poucas conexões
    const m119 = parseM119(await query('M119'))
    const m27 = parseM27(await query('M27'))
    const temps = parseM105(await query('M105'))
    const { state, message } = mapTcpState(m119.machineStatus)
    const active = state === 'printing' || state === 'paused'
    const finished = state === 'finished'
    return {
      state,
      progress: finished ? 1 : active ? m27.progress : 0,
      fileName: active || finished ? m119.currentFile : null,
      elapsedS: null,
      remainingS: null,
      ...temps,
      light: m119.led,
      message: message ?? null,
    }
  }

  return {
    capabilities,

    status(): Promise<PrinterStatus> {
      // o monitor chama a cada poucos segundos: consultas em andamento ou recentes são reaproveitadas
      if (cached && now() - cached.at < minIntervalMs) return cached.promise
      const entry = { at: now(), promise: readStatus() }
      cached = entry
      // erro não fica em cache
      entry.promise.catch(() => {
        if (cached === entry) cached = null
      })
      return entry.promise
    },

    snapshot: () => readMjpegFrame(streamUrl, doFetch, snapshotTimeoutMs),

    pause: refuse,
    resume: refuse,
    cancel: refuse,
    upload: refuse,
    setTemp: refuse,
    setLight: refuse,
    home: refuse,
    jog: refuse,

    cameraStreamUrl: () => streamUrl,
    fileGrams: async () => null,
  }
}
