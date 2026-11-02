import type { Cloud, JobRow } from '../cloud'
import type { Logger } from '../log'

export type LoopStateKind = 'idle' | 'working' | 'paused' | 'offline'

export interface LoopState {
  kind: LoopStateKind
  /** Nome do arquivo ou palavras-chave do trabalho em andamento. */
  job: string | null
}

/** O que um handler devolve: o resultado do job e os arquivos da nuvem a apagar depois que ele for registrado. */
export interface JobOutcome {
  result: unknown
  cleanup?: string[]
}

export type JobHandler = (job: JobRow, signal: AbortSignal) => Promise<JobOutcome>

export interface JobLoopDeps {
  cloud: Pick<
    Cloud,
    'claim' | 'heartbeat' | 'finish' | 'fail' | 'release' | 'presence' | 'requeueStale' | 'onJobInserted' | 'listOldOutputs' | 'removeFiles'
  >
  handlers: { slice: JobHandler; market: JobHandler }
  caps: string[]
  log: Pick<Logger, 'info' | 'warn' | 'error'>
  clock?: () => number
  pollMs?: number
  heartbeatMs?: number
  /** Espera entre tentativas de registrar o resultado (dobra a cada falha). */
  finishRetryMs?: number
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
const FINISH_TRIES = 3
const FINISH_RETRY_MS = 2_000
const BACKOFF_START_MS = 5_000
const BACKOFF_MAX_MS = 5 * 60_000

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function describeJob(job: JobRow): string {
  const p = job.payload
  if (job.kind === 'slice' && Array.isArray(p.inputs) && p.inputs.length > 0) {
    const pieces = (p.inputs as Array<{ copies?: unknown }>).reduce(
      (n, i) => n + (typeof i?.copies === 'number' ? i.copies : 1),
      0,
    )
    return `${p.inputs.length} arquivos (${pieces} peças)`
  }
  const name = job.kind === 'slice' ? p.fileName : p.keywords
  return typeof name === 'string' && name !== '' ? name : job.kind
}

export function createJobLoop(deps: JobLoopDeps): JobLoop {
  const { cloud, log } = deps
  const pollMs = deps.pollMs ?? 30_000
  const heartbeatMs = deps.heartbeatMs ?? 30_000
  const clock = deps.clock ?? Date.now
  const finishRetryMs = deps.finishRetryMs ?? FINISH_RETRY_MS

  let started = false
  let paused = false
  /** Pausado pelo app (coluna `agents.paused`), lido na presença. */
  let cloudPaused = false
  let stopping = false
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
    if (paused || cloudPaused) return { kind: 'paused', job: null }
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

  async function finishWithRetry(jobId: string, result: unknown): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      try {
        await cloud.finish(jobId, result)
        return
      } catch (e) {
        if (attempt >= FINISH_TRIES) throw e
        log.warn(`Não consegui registrar o resultado do trabalho ${jobId} (tentativa ${attempt}): ${message(e)}`)
        await new Promise((resolve) => setTimeout(resolve, finishRetryMs * 2 ** (attempt - 1)))
      }
    }
  }

  async function runJob(job: JobRow, label: string, abort: AbortController): Promise<void> {
    let cancelled = false
    let lost = false
    let beating = false
    const beat = setInterval(() => {
      if (beating) return
      beating = true
      cloud
        .heartbeat(job.id)
        .then((status) => {
          if (status === 'lost' && !lost) {
            lost = true
            log.warn(`Trabalho ${job.id} não pertence mais a este agente; abandonando.`)
            abort.abort()
          } else if (status === 'cancelled' && !cancelled) {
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
      let outcome: JobOutcome | null = null
      let failure: unknown = null
      try {
        outcome = await handler(job, abort.signal)
      } catch (e) {
        failure = e
      }
      if (lost) return
      if (cancelled) await cloud.fail(job.id, 'Cancelado')
      else if (stopping && abort.signal.aborted) {
        // Encerrando o agente: devolve o trabalho para outro agente (ou este, na próxima vez) em vez de falhar.
        await cloud.release(job.id)
        log.info(`Trabalho ${job.id} devolvido à fila.`)
      } else if (abort.signal.aborted) await cloud.fail(job.id, 'Cancelado')
      else if (outcome) {
        await finishWithRetry(job.id, outcome.result)
        log.info(`Trabalho ${job.id} concluído.`)
        if (outcome.cleanup && outcome.cleanup.length > 0) {
          await cloud.removeFiles(outcome.cleanup).catch((e: unknown) => log.warn(`Não consegui apagar a entrada: ${message(e)}`))
        }
      } else {
        log.error(`Trabalho ${job.id} falhou: ${message(failure)}`)
        await cloud.fail(job.id, message(failure))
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

  function sendPresence(): Promise<void> {
    return cloud
      .presence()
      .then(({ paused: remote }) => {
        if (remote === cloudPaused) return
        cloudPaused = remote
        log.info(remote ? 'Agente pausado pelo app.' : 'Agente retomado pelo app.')
        refresh()
        if (!remote) void tick()
      })
      .catch((e: unknown) => log.warn(`Presença falhou: ${message(e)}`))
  }

  async function tick(): Promise<void> {
    if (!started || paused || cloudPaused || current || claiming) return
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
      // parou enquanto reivindicava: devolve para a fila para não ficar preso
      await cloud.release(job.id).catch(() => {})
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
      stopping = false
      subscription = cloud.onJobInserted((job) => {
        if (job.status === 'queued') void tick()
      })
      intervals.push(
        setInterval(sendPresence, PRESENCE_MS),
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
      void sendPresence().finally(() => void tick())
    },

    async stop() {
      started = false
      stopping = true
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
