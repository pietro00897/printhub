import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSnapshots } from './snapshots'

function setup(opts: { state?: 'printing' | 'idle'; jpeg?: Buffer; sharp?: boolean } = {}) {
  let viewing: () => void = () => {}
  const cloud = {
    onBroadcast: vi.fn((_c: string, _e: string, cb: (p: unknown) => void) => {
      viewing = () => cb({})
      return { unsubscribe: vi.fn() }
    }),
    broadcast: vi.fn(async () => {}),
    userId: vi.fn(async () => 'u1'),
    uploadSnapshot: vi.fn(async (id: string) => `u/${id}/latest.jpg`),
  }
  const driver = { snapshot: vi.fn(async () => opts.jpeg ?? Buffer.from('jpeg')) }
  const onPath = vi.fn()
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const sharp = opts.sharp ? (() => {
    const chain: Record<string, unknown> = {}
    for (const k of ['rotate', 'resize', 'jpeg']) chain[k] = () => chain
    chain.toBuffer = async () => Buffer.from('small')
    return chain
  }) : undefined
  const s = createSnapshots({
    cloud, printers: [{ printerId: 'p1', driver }], stateOf: () => opts.state ?? 'idle', onPath, log,
    loadSharp: async () => (sharp as never) ?? null,
  })
  return { s, cloud, driver, onPath, viewing: () => viewing() }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('snapshots', () => {
  it('sem espectadores não manda frames; com viewing manda a cada 2 s e para 30 s depois', async () => {
    const t = setup()
    t.s.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(t.cloud.onBroadcast).toHaveBeenCalledWith('printer:u1:p1', 'viewing', expect.any(Function))
    await vi.advanceTimersByTimeAsync(6_000)
    expect(t.cloud.broadcast).not.toHaveBeenCalled()
    t.viewing()
    expect(t.s.isViewed('p1')).toBe(true)
    await vi.advanceTimersByTimeAsync(6_000)
    expect(t.cloud.broadcast).toHaveBeenCalledTimes(3)
    expect(t.cloud.broadcast).toHaveBeenCalledWith('printer:u1:p1', 'frame', {
      jpegBase64: Buffer.from('jpeg').toString('base64'), at: expect.any(String),
    })
    await vi.advanceTimersByTimeAsync(30_000)
    const n = t.cloud.broadcast.mock.calls.length
    await vi.advanceTimersByTimeAsync(10_000)
    expect(t.cloud.broadcast).toHaveBeenCalledTimes(n)
    expect(t.s.isViewed('p1')).toBe(false)
    t.s.stop()
  })

  it('sem sharp: pula frames maiores que 150 KB', async () => {
    const t = setup({ jpeg: Buffer.alloc(151 * 1024) })
    t.s.start()
    await vi.advanceTimersByTimeAsync(0)
    t.viewing()
    await vi.advanceTimersByTimeAsync(4_000)
    expect(t.cloud.broadcast).not.toHaveBeenCalled()
    t.s.stop()
  })

  it('sem sharp: um frame de exatamente 150 KB passa', async () => {
    const t = setup({ jpeg: Buffer.alloc(150 * 1024) })
    t.s.start()
    await vi.advanceTimersByTimeAsync(0)
    t.viewing()
    await vi.advanceTimersByTimeAsync(2_000)
    expect(t.cloud.broadcast).toHaveBeenCalledTimes(1)
    t.s.stop()
  })

  it('o tópico leva o uid do dono; se o uid falha, tenta de novo', async () => {
    const t = setup()
    t.cloud.userId.mockRejectedValueOnce(new Error('sem sessão'))
    t.s.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(t.cloud.onBroadcast).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(t.cloud.onBroadcast).toHaveBeenCalledWith('printer:u1:p1', 'viewing', expect.any(Function))
    t.s.stop()
  })

  it('com sharp: usa a imagem reduzida', async () => {
    const t = setup({ jpeg: Buffer.alloc(300 * 1024), sharp: true })
    t.s.start()
    await vi.advanceTimersByTimeAsync(0)
    t.viewing()
    await vi.advanceTimersByTimeAsync(2_000)
    expect(t.cloud.broadcast).toHaveBeenCalledWith('printer:u1:p1', 'frame', expect.objectContaining({ jpegBase64: Buffer.from('small').toString('base64') }))
    t.s.stop()
  })

  it('imprimindo: sobe no bucket a cada 60 s e avisa o caminho', async () => {
    const t = setup({ state: 'printing' })
    t.s.start()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(t.cloud.uploadSnapshot).toHaveBeenCalledTimes(1)
    expect(t.onPath).toHaveBeenCalledWith('p1', 'u/p1/latest.jpg')
    t.s.stop()
  })

  it('parado: não sobe no bucket', async () => {
    const t = setup({ state: 'idle' })
    t.s.start()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(t.cloud.uploadSnapshot).not.toHaveBeenCalled()
    t.s.stop()
  })
})
