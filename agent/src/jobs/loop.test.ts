import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JobRow, JobStatus } from '../cloud'
import { createJobLoop, type JobLoopDeps, type LoopState } from './loop'

const job = (id: string, kind: 'slice' | 'market' = 'slice', payload: Record<string, unknown> = { fileName: 'peca.stl' }): JobRow => ({
  id, owner_id: 'o', kind, status: 'running', requires: 'slice:orca', payload, result: null,
  error: null, agent_id: 'a', attempts: 1, created_at: '',
})

function setup(over: { claims?: Array<JobRow | null | Error>; slice?: JobLoopDeps['handlers']['slice']; heartbeat?: () => Promise<JobStatus | 'lost'>; presence?: () => Promise<{ paused: boolean }>; finish?: () => Promise<void> } = {}) {
  const claims = [...(over.claims ?? [])]
  const cloud = {
    claim: vi.fn(async () => {
      const next = claims.shift() ?? null
      if (next instanceof Error) throw next
      return next
    }),
    heartbeat: vi.fn(over.heartbeat ?? (async (): Promise<JobStatus | 'lost'> => 'running')),
    finish: vi.fn(over.finish ?? (async () => {})),
    fail: vi.fn(async () => {}),
    release: vi.fn(async () => {}),
    presence: vi.fn(over.presence ?? (async () => ({ paused: false }))),
    requeueStale: vi.fn(async () => 0),
    listOldOutputs: vi.fn(async () => [] as string[]),
    removeFiles: vi.fn(async () => {}),
    onJobInserted: vi.fn((cb: (j: JobRow) => void) => {
      inserted = cb
      return { unsubscribe: vi.fn() }
    }),
  }
  let inserted: (j: JobRow) => void = () => {}
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const slice = vi.fn(over.slice ?? (async () => ({ result: { ok: 1 } })))
  const market = vi.fn(async () => ({ result: { m: 1 } }))
  const loop = createJobLoop({ cloud, handlers: { slice, market }, caps: ['slice:orca'], log })
  const states: LoopState[] = []
  loop.onState((s) => states.push(s))
  return { cloud, loop, slice, market, states, log, insert: (j: JobRow) => inserted(j) }
}

const flush = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('createJobLoop', () => {
  it('claim → handler → finish', async () => {
    const s = setup({ claims: [job('j1')] })
    s.loop.start()
    await flush()
    expect(s.cloud.claim).toHaveBeenCalledWith(['slice:orca'])
    expect(s.slice).toHaveBeenCalledTimes(1)
    expect(s.cloud.finish).toHaveBeenCalledWith('j1', { ok: 1 })
    expect(s.cloud.fail).not.toHaveBeenCalled()
    expect(s.states.map((x) => x.kind)).toEqual(['working', 'idle'])
    expect(s.states[0].job).toBe('peca.stl')
    await s.loop.stop()
  })

  it('trabalho da mesa é descrito como N arquivos (M peças)', async () => {
    const inputs = [
      { path: 'o/j1/input-0.stl', fileName: 'a.stl', copies: 2 },
      { path: 'o/j1/input-1.stl', fileName: 'b.stl', copies: 3 },
    ]
    const s = setup({ claims: [job('j1', 'slice', { fileName: 'a.stl', inputs })] })
    s.loop.start()
    await flush()
    expect(s.states[0].job).toBe('2 arquivos (5 peças)')
    await s.loop.stop()
  })

  it('despacha market e usa as palavras-chave como nome', async () => {
    const s = setup({ claims: [job('j1', 'market', { keywords: 'pla branco' })] })
    s.loop.start()
    await flush()
    expect(s.market).toHaveBeenCalledTimes(1)
    expect(s.states[0]).toEqual({ kind: 'working', job: 'pla branco' })
    await s.loop.stop()
  })

  it('erro do handler → fail com a mensagem', async () => {
    const s = setup({ claims: [job('j1')], slice: async () => { throw new Error('Fatiador quebrou') } })
    s.loop.start()
    await flush()
    expect(s.cloud.fail).toHaveBeenCalledWith('j1', 'Fatiador quebrou')
    expect(s.cloud.finish).not.toHaveBeenCalled()
    await s.loop.stop()
  })

  it('cancelado no heartbeat → aborta o handler e registra "Cancelado"', async () => {
    let aborted = false
    const s = setup({
      claims: [job('j1')],
      heartbeat: async () => 'cancelled',
      slice: (_j, signal) =>
        new Promise((_, reject) =>
          signal.addEventListener('abort', () => {
            aborted = true
            reject(new Error('Trabalho cancelado.'))
          }),
        ),
    })
    s.loop.start()
    await flush()
    expect(s.loop.state.kind).toBe('working')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(s.cloud.heartbeat).toHaveBeenCalledWith('j1')
    expect(aborted).toBe(true)
    expect(s.cloud.fail).toHaveBeenCalledWith('j1', 'Cancelado')
    expect(s.cloud.fail).not.toHaveBeenCalledWith('j1', 'Trabalho cancelado.')
    expect(s.loop.state.kind).toBe('idle')
    await s.loop.stop()
  })

  it('envia heartbeat a cada 30 s enquanto roda', async () => {
    let release: () => void = () => {}
    const s = setup({ claims: [job('j1')], slice: () => new Promise((r) => (release = () => r({ result: {} }))) })
    s.loop.start()
    await vi.advanceTimersByTimeAsync(65_000)
    expect(s.cloud.heartbeat).toHaveBeenCalledTimes(2)
    release()
    await flush()
    expect(s.cloud.finish).toHaveBeenCalled()
    await s.loop.stop()
  })

  it('pausado não faz claim; retomar volta a buscar', async () => {
    const s = setup({ claims: [job('j1')] })
    s.loop.pause()
    s.loop.start()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(s.cloud.claim).not.toHaveBeenCalled()
    expect(s.loop.state.kind).toBe('paused')
    s.loop.resume()
    await flush()
    expect(s.cloud.claim).toHaveBeenCalledTimes(2) // o job e, ao terminar, mais uma busca
    expect(s.cloud.finish).toHaveBeenCalledWith('j1', { ok: 1 })
    await s.loop.stop()
  })

  it('offline → backoff exponencial → recupera sozinho', async () => {
    const s = setup({ claims: [new Error('fetch failed'), new Error('fetch failed'), new Error('fetch failed'), null, job('j2')] })
    s.loop.start()
    await flush()
    expect(s.loop.state.kind).toBe('offline')
    expect(s.cloud.claim).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(s.cloud.claim).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(9_000)
    expect(s.cloud.claim).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(s.cloud.claim).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(s.cloud.claim).toHaveBeenCalledTimes(4)
    expect(s.loop.state.kind).toBe('idle')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(s.cloud.finish).toHaveBeenCalledWith('j2', { ok: 1 })
    await s.loop.stop()
  })

  it('o backoff não passa de 5 minutos', async () => {
    const s = setup({ claims: Array.from({ length: 20 }, () => new Error('x')) })
    s.loop.start()
    await vi.advanceTimersByTimeAsync(20 * 60_000)
    const before = s.cloud.claim.mock.calls.length
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(s.cloud.claim.mock.calls.length - before).toBe(1)
    await s.loop.stop()
  })

  it('um job por vez, mesmo com Realtime durante o trabalho', async () => {
    let release: () => void = () => {}
    const s = setup({ claims: [job('j1'), job('j2')], slice: () => new Promise((r) => (release = () => r({ result: {} }))) })
    s.loop.start()
    await flush()
    s.insert({ ...job('j2'), status: 'queued' })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(s.cloud.claim).toHaveBeenCalledTimes(1)
    expect(s.slice).toHaveBeenCalledTimes(1)
    release()
    await flush()
    // ao terminar, pega o próximo
    expect(s.cloud.claim).toHaveBeenCalledTimes(2)
    expect(s.slice).toHaveBeenCalledTimes(2)
    release()
    await s.loop.stop()
  })

  it('o Realtime acorda o loop antes do polling', async () => {
    const s = setup({ claims: [null, job('j1')] })
    s.loop.start()
    await flush()
    s.insert({ ...job('j1'), status: 'queued' })
    await flush()
    expect(s.cloud.finish).toHaveBeenCalledWith('j1', { ok: 1 })
    await s.loop.stop()
  })

  it('polling a cada 30 s', async () => {
    const s = setup()
    s.loop.start()
    await vi.advanceTimersByTimeAsync(95_000)
    expect(s.cloud.claim).toHaveBeenCalledTimes(4)
    await s.loop.stop()
  })

  it('presença a cada 30 s e requeue a cada 60 s', async () => {
    const s = setup()
    s.loop.start()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(s.cloud.presence).toHaveBeenCalledTimes(5) // uma ao iniciar + a cada 30 s
    expect(s.cloud.requeueStale).toHaveBeenCalledTimes(2)
    await s.loop.stop()
  })

  it('limpa saídas com mais de 7 dias ao iniciar e 1x por dia', async () => {
    const s = setup()
    s.cloud.listOldOutputs.mockResolvedValue(['u/j/a.gcode.3mf'])
    s.loop.start()
    await flush()
    expect(s.cloud.listOldOutputs).toHaveBeenCalledWith(7)
    expect(s.cloud.removeFiles).toHaveBeenCalledWith(['u/j/a.gcode.3mf'])
    await vi.advanceTimersByTimeAsync(23 * 3600_000)
    expect(s.cloud.listOldOutputs).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2 * 3600_000)
    expect(s.cloud.listOldOutputs).toHaveBeenCalledTimes(2)
    await s.loop.stop()
  })

  it('stop aborta o job em andamento, devolve à fila (sem fail) e para os timers', async () => {
    const s = setup({
      claims: [job('j1')],
      slice: (_j, signal) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('Trabalho cancelado.')))),
    })
    s.loop.start()
    await flush()
    await s.loop.stop()
    expect(s.cloud.release).toHaveBeenCalledWith('j1')
    expect(s.cloud.fail).not.toHaveBeenCalled()
    expect(s.cloud.finish).not.toHaveBeenCalled()
    const claims = s.cloud.claim.mock.calls.length
    await vi.advanceTimersByTimeAsync(120_000)
    expect(s.cloud.claim.mock.calls.length).toBe(claims)
  })

  it('agente pausado pelo app: estado "paused", sem claim; ao retomar volta a buscar', async () => {
    let paused = true
    const s = setup({ claims: [job('j1')], presence: async () => ({ paused }) })
    s.loop.start()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(s.loop.state.kind).toBe('paused')
    expect(s.cloud.claim).not.toHaveBeenCalled()
    paused = false
    await vi.advanceTimersByTimeAsync(30_000)
    expect(s.cloud.claim).toHaveBeenCalled()
    expect(s.cloud.finish).toHaveBeenCalledWith('j1', { ok: 1 })
    expect(s.loop.state.kind).toBe('idle')
    await s.loop.stop()
  })

  it('apaga a entrada (cleanup) só depois do finish', async () => {
    const order: string[] = []
    const s = setup({
      claims: [job('j1')],
      slice: async () => ({ result: { ok: 1 }, cleanup: ['o/j1/peca.stl'] }),
      finish: async () => void order.push('finish'),
    })
    s.cloud.removeFiles.mockImplementation(async () => void order.push('remove'))
    s.loop.start()
    await flush()
    expect(order).toEqual(['finish', 'remove'])
    expect(s.cloud.removeFiles).toHaveBeenCalledWith(['o/j1/peca.stl'])
    await s.loop.stop()
  })

  it('finish falha: tenta de novo com backoff e depois apaga a entrada', async () => {
    let calls = 0
    const s = setup({
      claims: [job('j1')],
      slice: async () => ({ result: { ok: 1 }, cleanup: ['o/j1/peca.stl'] }),
      finish: async () => {
        if (++calls < 3) throw new Error('rede')
      },
    })
    s.loop.start()
    await flush()
    expect(s.cloud.finish).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(s.cloud.finish).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(4_000)
    expect(s.cloud.finish).toHaveBeenCalledTimes(3)
    expect(s.cloud.removeFiles).toHaveBeenCalledWith(['o/j1/peca.stl'])
    expect(s.cloud.fail).not.toHaveBeenCalled()
    await s.loop.stop()
  })

  it('finish falha nas 3 tentativas: mantém a entrada e não chama fail', async () => {
    const s = setup({
      claims: [job('j1')],
      slice: async () => ({ result: { ok: 1 }, cleanup: ['o/j1/peca.stl'] }),
      finish: async () => {
        throw new Error('rede')
      },
    })
    s.loop.start()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(s.cloud.finish).toHaveBeenCalledTimes(3)
    expect(s.cloud.removeFiles).not.toHaveBeenCalled()
    expect(s.cloud.fail).not.toHaveBeenCalled()
    expect(s.log.error).toHaveBeenCalledWith(expect.stringContaining('Não consegui registrar o resultado do trabalho j1'))
    await s.loop.stop()
  })

  it('heartbeat "lost": aborta o handler sem chamar fail nem finish', async () => {
    let aborted = false
    const s = setup({
      claims: [job('j1')],
      heartbeat: async () => 'lost',
      slice: (_j, signal) =>
        new Promise((_, reject) =>
          signal.addEventListener('abort', () => {
            aborted = true
            reject(new Error('Trabalho cancelado.'))
          }),
        ),
    })
    s.loop.start()
    await flush()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(aborted).toBe(true)
    expect(s.cloud.fail).not.toHaveBeenCalled()
    expect(s.cloud.finish).not.toHaveBeenCalled()
    expect(s.cloud.release).not.toHaveBeenCalled()
    expect(s.loop.state.kind).toBe('idle')
    await s.loop.stop()
  })
})
