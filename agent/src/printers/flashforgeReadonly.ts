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
  fetch?: FetchFn
  /** Injetável nos testes; o padrão é `queryTcp` (lista branca de comandos de leitura). */
  query?: (cmd: string) => Promise<string>
}

const READONLY = 'A AD5X está em modo só leitura no PrintHub.'

export function createFlashforgeReadonlyDriver(opts: FlashforgeReadonlyOptions): PrinterDriver {
  const doFetch: FetchFn = opts.fetch ?? fetch
  const streamUrl = `http://${opts.host.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '')}:${opts.cameraPort ?? 8080}/?action=stream`
  const snapshotTimeoutMs = opts.snapshotTimeoutMs ?? 5_000
  const query = opts.query ?? ((cmd: string) => queryTcp(opts.host, cmd, { port: opts.tcpPort, timeoutMs: opts.timeoutMs }))
  const capabilities: Capability[] = ['camera']
  const refuse = (): Promise<never> => Promise.reject(new Error(READONLY))

  return {
    capabilities,

    async status(): Promise<PrinterStatus> {
      // em série, nunca em paralelo: o firmware aceita poucas conexões
      const m119 = parseM119(await query('M119'))
      const m27 = parseM27(await query('M27'))
      const temps = parseM105(await query('M105'))
      const state = mapTcpState(m119.machineStatus)
      const active = state === 'printing' || state === 'paused'
      return {
        state,
        progress: active ? m27.progress : 0,
        fileName: active ? m119.currentFile : null,
        elapsedS: null,
        remainingS: null,
        ...temps,
        light: m119.led,
        message: null,
      }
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
