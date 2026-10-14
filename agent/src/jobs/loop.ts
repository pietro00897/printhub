import type { Cloud, JobRow } from '../cloud'
import type { Logger } from '../log'

export type LoopStateKind = 'idle' | 'working' | 'paused' | 'offline'

export interface LoopState {
  kind: LoopStateKind
  /** Nome do arquivo ou palavras-chave do trabalho em andamento. */
  job: string | null
}

export type JobHandler = (job: JobRow, signal: AbortSignal) => Promise<unknown>

export interface JobLoopDeps {
  cloud: Pick<
    Cloud,
    'claim' | 'heartbeat' | 'finish' | 'fail' | 'presence' | 'requeueStale' | 'onJobInserted' | 'listOldOutputs' | 'removeFiles'
  >
  handlers: { slice: JobHandler; market: JobHandler }
  caps: string[]
  log: Pick<Logger, 'info' | 'warn' | 'error'>
  clock?: () => number
  pollMs?: number
  heartbeatMs?: number
}

export interface JobLoop {
  start(): void
  stop(): Promise<void>
  pause(): void
  resume(): void
  readonly state: LoopState
  onState(cb: (state: LoopState) => void): () => void
}

const PRESENCE_MS = 30_000
const REQUEUE_MS = 60_000
const CLEANUP_MS = 24 * 60 * 60 * 1000
const OUTPUT_DAYS = 7
const BACKOFF_START_MS = 5_000
const BACKOFF_MAX_MS = 5 * 60_000

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function describeJob(job: JobRow): string {
  const p = job.payload
  const name = job.kind === 'slice' ? p.fileName : p.keywords
  return typeof name === 'string' && name !== '' ? name : job.kind
}

export function createJobLoop(deps: JobLoopDeps): JobLoop {
  const { cloud, log } = deps
  const pollMs = deps.pollMs ?? 30_000
  const heartbeatMs = deps.heartbeatMs ?? 30_000
  const clock = deps.clock ?? Date.now

  let started = false
  let paused = false
  let offline = false
  let current: { label: string; abort: AbortController; done: Promise<void> } | null = null
  let claiming = false
  let backoff = 0
  let pollTimer: ReturnType<typeof setTimeout> | null = null
  const intervals: Array<ReturnType<typeof setInterval>> = []
  let subscription: { unsubscribe(): void } | null = null
  let lastCleanup: number | null = null
  const listeners = new Set<(s: LoopState) => void>()
  let state: LoopState = { kind: 'idle', job: null }

  function computeState(): LoopState {
    if (current) return { kind: 'working', job: current.label }
    if (paused) return { kind: 'paused', job: null }
    if (offline) return { kind: 'offline', job: null }
    return { kind: 'idle', job: null }
  }

  function refresh(): void {
    const next = computeState()
    if (next.kind === state.kind && next.job === state.job) return
    state = next
    for (const cb of listeners) cb(state)
  }

  function schedulePoll(): void {
    if (!started) return
    if (pollTimer) clearTimeout(pollTimer)
    pollTimer = setTimeout(() => void tick(), offline ? backoff : pollMs)
  }

  async function cleanOutputs(): Promise<void> {
    try {
      const old = await cloud.listOldOutputs(OUTPUT_DAYS)
      if (old.length > 0) {
        await cloud.removeFiles(old)
        log.info(`Limpeza: ${old.length} arquivo(s) de saída antigos apagados.`)
      }
    } catch (e) {
      log.warn(`Não consegui limpar as saídas antigas: ${message(e)}`)
    }
  }

  async function runJob(job: JobRow, label: string, abort: AbortController): Promise<void> {
    let cancelled = false
    let beating = false
    const beat = setInterval(() => {
      if (beating) return
      beating = true
      cloud
        .heartbeat(job.id)
        .then((status) => {
          if (status === 'cancelled' && !cancelled) {
            cancelled = true
            log.info(`Trabalho ${job.id} cancelado pelo app.`)
            abort.abort()
          }
        })
        .catch((e: unknown) => log.warn(`Heartbeat falhou: ${message(e)}`))
        .finally(() => {
          beating = false
        })
    }, heartbeatMs)

    try {
      log.info(`Trabalho ${job.id} (${job.kind}): ${label}`)
      const handler = job.kind === 'slice' ? deps.handlers.slice : deps.handlers.market
      try {
        const result = await handler(job, abort.signal)
        if (cancelled || abort.signal.aborted) await cloud.fail(job.id, 'Cancelado')
        else {
          await cloud.finish(job.id, result)
          log.info(`Trabalho ${job.id} concluído.`)
        }
      } catch (e) {
        if (cancelled || abort.signal.aborted) {
          await cloud.fail(job.id, 'Cancelado')
        } else {
          log.error(`Trabalho ${job.id} falhou: ${message(e)}`)
          await cloud.fail(job.id, message(e))
        }
      }
    } catch (e) {
      // Não consegui nem registrar o resultado: provavelmente sem rede.
      log.error(`Não consegui registrar o resultado do trabalho ${job.id}: ${message(e)}`)
      offline = true
      backoff = backoff === 0 ? BACKOFF_START_MS : Math.min(backoff * 2, BACKOFF_MAX_MS)
    } finally {
      clearInterval(beat)
    }
  }

  async function tick(): Promise<void> {
    if (!started || paused || current || claiming) return
    claiming = true
    let job: JobRow | null = null
    try {
      job = await cloud.claim(deps.caps)
      if (offline) log.info('Conexão restabelecida.')
      offline = false
      backoff = 0
    } catch (e) {
      backoff = backoff === 0 ? BACKOFF_START_MS : Math.min(backoff * 2, BACKOFF_MAX_MS)
      if (!offline) log.warn(`Sem conexão com a nuvem: ${message(e)}`)
      offline = true
    } finally {
      claiming = false
    }

    if (job && started) {
      const abort = new AbortController()
      const label = describeJob(job)
      const claimed = job
      current = { label, abort, done: Promise.resolve() }
      current.done = runJob(claimed, label, abort).finally(() => {
        current = null
        refresh()
        void tick()
      })
    } else if (job) {
      // parou enquanto reivindicava: devolve como falha para não ficar preso
      await cloud.fail(job.id, 'Agente parado antes de iniciar o trabalho.').catch(() => {})
    }
    refresh()
    if (!current) schedulePoll()
  }

  return {
    get state() {
      return state
    },

    onState(cb) {
      listeners.add(cb)
      return () => void listeners.delete(cb)
    },

    start() {
      if (started) return
      started = true
      subscription = cloud.onJobInserted((job) => {
        if (job.status === 'queued') void tick()
      })
      intervals.push(
        setInterval(() => {
          cloud.presence().catch((e: unknown) => log.warn(`Presença falhou: ${message(e)}`))
        }, PRESENCE_MS),
        setInterval(() => {
          cloud.requeueStale().catch((e: unknown) => log.warn(`Limpeza da fila falhou: ${message(e)}`))
        }, REQUEUE_MS),
        setInterval(() => {
          if (lastCleanup === null || clock() - lastCleanup >= CLEANUP_MS) {
            lastCleanup = clock()
            void cleanOutputs()
          }
        }, 60_000),
      )
      lastCleanup = clock()
      void cleanOutputs()
      void tick()
    },

    async stop() {
      started = false
      if (pollTimer) clearTimeout(pollTimer)
      pollTimer = null
      for (const i of intervals.splice(0)) clearInterval(i)
      subscription?.unsubscribe()
      subscription = null
      const running = current
      if (running) {
        running.abort.abort()
        await running.done
      }
    },

    pause() {
      paused = true
      refresh()
    },

    resume() {
      if (!paused) return
      paused = false
      refresh()
      void tick()
    },
  }
}
