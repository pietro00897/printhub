import type { Cloud } from '../cloud'
import type { Logger } from '../log'
import type { PrinterDriver } from './driver'
import type { PrinterState } from './types'

export interface SnapshotPrinter {
  printerId: string
  driver: Pick<PrinterDriver, 'snapshot'>
}

type Shrink = (jpeg: Buffer, maxBytes: number) => Promise<Buffer | null>

export interface SnapshotsDeps {
  cloud: Pick<Cloud, 'onBroadcast' | 'broadcast' | 'uploadSnapshot' | 'userId'>
  printers: SnapshotPrinter[]
  stateOf(printerId: string): PrinterState | null
  onPath(printerId: string, path: string): void
  log: Pick<Logger, 'info' | 'warn' | 'error'>
  now?: () => number
  /** Substituível nos testes: carrega o `sharp`, ou null se não estiver instalado. */
  loadSharp?: () => Promise<SharpLike | null>
  liveMs?: number
  bucketMs?: number
}

export type SharpLike = (input: Buffer) => {
  rotate(): ReturnType<SharpLike>
  resize(opts: { width: number; height: number; fit: 'inside'; withoutEnlargement: boolean }): ReturnType<SharpLike>
  jpeg(opts: { quality: number }): ReturnType<SharpLike>
  toBuffer(): Promise<Buffer>
}

export interface Snapshots {
  start(): void
  stop(): void
  isViewed(printerId: string): boolean
}

/** Limite do JPEG antes do base64 (o broadcast do Realtime tem teto de payload). */
export const LIVE_MAX_BYTES = 150 * 1024
export const BUCKET_MAX_BYTES = 1_500_000
const VIEWING_TTL_MS = 30_000
const MAX_SIDE = 640

async function defaultLoadSharp(): Promise<SharpLike | null> {
  try {
    const name = 'sharp' // variável: o esbuild não tenta empacotar; é opcional no Pi
    const mod = (await import(name)) as { default?: SharpLike }
    return mod.default ?? (mod as unknown as SharpLike)
  } catch {
    return null
  }
}

/** Tópico do broadcast: o uid no meio isola cada dono (a policy do Realtime confere o prefixo). */
export const printerTopic = (uid: string, printerId: string): string => `printer:${uid}:${printerId}`

export function createShrink(loadSharp: () => Promise<SharpLike | null> = defaultLoadSharp): Shrink {
  let loaded: Promise<SharpLike | null> | null = null
  return async (jpeg, maxBytes) => {
    loaded ??= loadSharp()
    const sharp = await loaded
    if (!sharp) return jpeg.length <= maxBytes ? jpeg : null
    for (const quality of [70, 50, 35]) {
      try {
        const out = await sharp(jpeg)
          .rotate()
          .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality })
          .toBuffer()
        if (out.length <= maxBytes) return out
      } catch {
        return jpeg.length <= maxBytes ? jpeg : null
      }
    }
    return null
  }
}

export function createSnapshots(deps: SnapshotsDeps): Snapshots {
  const { cloud, log } = deps
  const now = deps.now ?? Date.now
  const shrink = createShrink(deps.loadSharp)
  const viewersUntil = new Map<string, number>()
  const busy = new Set<string>()
  const timers: Array<ReturnType<typeof setInterval>> = []
  const subs: Array<{ unsubscribe(): void }> = []
  let uid: string | null = null
  let started = false
  let retry: ReturnType<typeof setTimeout> | null = null

  const viewed = (id: string): boolean => (viewersUntil.get(id) ?? 0) > now()

  async function live(p: SnapshotPrinter): Promise<void> {
    const key = `live:${p.printerId}`
    const owner = uid
    if (owner === null || !viewed(p.printerId) || busy.has(key)) return
    busy.add(key)
    try {
      const raw = await p.driver.snapshot()
      if (!raw) return
      const small = await shrink(raw, LIVE_MAX_BYTES)
      if (!small) return
      await cloud.broadcast(printerTopic(owner, p.printerId), 'frame', {
        jpegBase64: small.toString('base64'),
        at: new Date(now()).toISOString(),
      })
    } catch (e) {
      log.warn(`Foto ao vivo de ${p.printerId} falhou: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      busy.delete(key)
    }
  }

  async function bucket(p: SnapshotPrinter): Promise<void> {
    const key = `bucket:${p.printerId}`
    if (deps.stateOf(p.printerId) !== 'printing' || busy.has(key)) return
    busy.add(key)
    try {
      const raw = await p.driver.snapshot()
      if (!raw) return
      const small = await shrink(raw, BUCKET_MAX_BYTES)
      if (!small) return
      deps.onPath(p.printerId, await cloud.uploadSnapshot(p.printerId, small))
    } catch (e) {
      log.warn(`Foto de ${p.printerId} não foi salva: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      busy.delete(key)
    }
  }

  return {
    isViewed: viewed,
    start() {
      started = true
      timers.push(
        setInterval(() => deps.printers.forEach((p) => void live(p)), deps.liveMs ?? 2_000),
        setInterval(() => deps.printers.forEach((p) => void bucket(p)), deps.bucketMs ?? 60_000),
      )
      const subscribe = (): void => {
        cloud
          .userId()
          .then((id) => {
            if (!started) return
            uid = id
            for (const p of deps.printers) {
              try {
                subs.push(cloud.onBroadcast(printerTopic(id, p.printerId), 'viewing', () => viewersUntil.set(p.printerId, now() + VIEWING_TTL_MS)))
              } catch (e) {
                log.warn(`Não consegui escutar o canal de ${p.printerId}: ${e instanceof Error ? e.message : String(e)}`)
              }
            }
          })
          .catch((e: unknown) => {
            log.warn(`Não consegui identificar o usuário para os canais ao vivo: ${e instanceof Error ? e.message : String(e)}`)
            if (started) retry = setTimeout(subscribe, 10_000)
          })
      }
      subscribe()
    },
    stop() {
      started = false
      uid = null
      if (retry) clearTimeout(retry)
      retry = null
      for (const t of timers.splice(0)) clearInterval(t)
      for (const s of subs.splice(0)) s.unsubscribe()
    },
  }
}
