import { describe, expect, it, vi } from 'vitest'
import { createDiscoveringDriver } from './discovering'
import type { PrinterDriver } from './driver'

const OFFLINE = 'Impressora sem resposta.'
const okStatus = { state: 'idle', progress: 0, fileName: null, elapsedS: null, remainingS: null, nozzle: 25, nozzleTarget: 0, bed: 25, bedTarget: 0, light: null, message: null } as const

/** Driver falso por host; `down` lista os hosts que não respondem. */
function setup(opts: { initialHost?: string; down?: Set<string>; found?: () => { host: string; others: string[] } | null; rediscoverMs?: number; downMsg?: string } = {}) {
  const down = opts.down ?? new Set<string>()
  const made: string[] = []
  const make = (host: string): PrinterDriver =>
    ({
      capabilities: ['pause', 'camera'],
      status: vi.fn(async () => {
        if (down.has(host)) throw new Error(opts.downMsg ?? OFFLINE)
        return { ...okStatus, message: host }
      }),
      snapshot: vi.fn(async () => Buffer.from(host)),
      pause: vi.fn(async () => {}),
      resume: vi.fn(async () => {}),
      cancel: vi.fn(async () => {}),
      upload: vi.fn(async () => {}),
      setTemp: vi.fn(async () => {}),
      setLight: vi.fn(async () => {}),
      home: vi.fn(async () => {}),
      jog: vi.fn(async () => {}),
      cameraStreamUrl: () => (host ? `http://${host}/stream` : null),
      fileGrams: vi.fn(async () => null),
    }) as never
  const makeSpy = vi.fn((host: string) => {
    if (host) made.push(host)
    return make(host)
  })
  let clock = 1_000_000
  const discover = vi.fn(async (_hostname: string) => (opts.found ? opts.found() : null))
  const onHostChange = vi.fn()
  const log = { info: vi.fn(), warn: vi.fn() }
  const driver = createDiscoveringDriver({
    hostname: 'mkspi',
    initialHost: opts.initialHost,
    make: makeSpy,
    discover,
    rediscoverMs: opts.rediscoverMs ?? 60_000,
    now: () => clock,
    onHostChange,
    log,
  })
  return { driver, discover, onHostChange, log, made, down, advance: (ms: number) => (clock += ms) }
}

describe('createDiscoveringDriver', () => {
  it('capabilities vêm do driver criado por make', () => {
    expect(setup().driver.capabilities).toEqual(['pause', 'camera'])
  })

  it('com initialHost, usa esse host e não descobre', async () => {
    const t = setup({ initialHost: '10.0.0.5' })
    expect((await t.driver.status()).message).toBe('10.0.0.5')
    expect(t.discover).not.toHaveBeenCalled()
    expect(t.driver.cameraStreamUrl()).toBe('http://10.0.0.5/stream')
  })

  it('sem host, a primeira chamada descobre, avisa e loga', async () => {
    const t = setup({ found: () => ({ host: '192.168.3.20', others: [] }) })
    expect(t.driver.cameraStreamUrl()).toBeNull()
    expect((await t.driver.status()).message).toBe('192.168.3.20')
    expect(t.discover).toHaveBeenCalledWith('mkspi')
    expect(t.onHostChange).toHaveBeenCalledWith('192.168.3.20')
    expect(t.log.info).toHaveBeenCalledWith('Impressora mkspi encontrada em 192.168.3.20.')
    expect(t.driver.cameraStreamUrl()).toBe('http://192.168.3.20/stream')
  })

  it('sem host e sem achar: lança "Impressora sem resposta." e os demais métodos também', async () => {
    const t = setup()
    await expect(t.driver.status()).rejects.toThrow(OFFLINE)
    await expect(t.driver.pause()).rejects.toThrow(OFFLINE)
    await expect(t.driver.upload(Buffer.from('x'), 'a.gcode', {})).rejects.toThrow(OFFLINE)
    await expect(t.driver.jog('x', 1)).rejects.toThrow(OFFLINE)
    expect(await t.driver.snapshot()).toBeNull()
    expect(t.driver.cameraStreamUrl()).toBeNull()
    expect(t.onHostChange).not.toHaveBeenCalled()
  })

  it('o IP mudou: status falha, redescobre, troca o driver e responde no novo host', async () => {
    const t = setup({ initialHost: '10.0.0.5', down: new Set(['10.0.0.5']), found: () => ({ host: '10.0.0.9', others: [] }) })
    expect((await t.driver.status()).message).toBe('10.0.0.9')
    expect(t.onHostChange).toHaveBeenCalledWith('10.0.0.9')
    expect(t.log.info).toHaveBeenCalledWith('Impressora mkspi encontrada em 10.0.0.9.')
    expect((await t.driver.snapshot())?.toString()).toBe('10.0.0.9') // os demais métodos usam o driver novo
  })

  it('achou o mesmo host: não troca nem avisa', async () => {
    const t = setup({ initialHost: '10.0.0.5', down: new Set(['10.0.0.5']), found: () => ({ host: '10.0.0.5', others: [] }) })
    await expect(t.driver.status()).rejects.toThrow(OFFLINE)
    expect(t.onHostChange).not.toHaveBeenCalled()
    expect(t.made).toEqual(['10.0.0.5'])
  })

  it('descobre no máximo uma vez por rediscoverMs', async () => {
    const t = setup({ initialHost: '10.0.0.5', down: new Set(['10.0.0.5']) })
    await expect(t.driver.status()).rejects.toThrow(OFFLINE)
    await expect(t.driver.status()).rejects.toThrow(OFFLINE)
    expect(t.discover).toHaveBeenCalledTimes(1)
    t.advance(59_000)
    await expect(t.driver.status()).rejects.toThrow(OFFLINE)
    expect(t.discover).toHaveBeenCalledTimes(1)
    t.advance(1_000)
    await expect(t.driver.status()).rejects.toThrow(OFFLINE)
    expect(t.discover).toHaveBeenCalledTimes(2)
  })

  it('chamadas ao mesmo tempo compartilham a mesma busca', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const t = setup({ found: () => ({ host: '10.0.0.9', others: [] }) })
    t.discover.mockImplementation(async () => {
      await gate
      return { host: '10.0.0.9', others: [] }
    })
    const calls = [t.driver.status(), t.driver.status(), t.driver.status()]
    release()
    const results = await Promise.all(calls)
    expect(results.map((r) => r.message)).toEqual(['10.0.0.9', '10.0.0.9', '10.0.0.9'])
    expect(t.discover).toHaveBeenCalledTimes(1)
    expect(t.onHostChange).toHaveBeenCalledTimes(1)
  })

  it('erro de status que não é "sem resposta" não dispara descoberta', async () => {
    const t = setup({ initialHost: '10.0.0.5', down: new Set(['10.0.0.5']), downMsg: 'Resposta inválida da impressora.' })
    await expect(t.driver.status()).rejects.toThrow('Resposta inválida')
    expect(t.discover).not.toHaveBeenCalled()
  })

  it('avisa no log quando há mais de uma impressora com o hostname', async () => {
    const t = setup({ found: () => ({ host: '10.0.0.9', others: ['10.0.0.40'] }) })
    await t.driver.status()
    expect(t.log.warn).toHaveBeenCalledWith(expect.stringContaining('10.0.0.40'))
  })
})
