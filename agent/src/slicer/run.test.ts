import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runSlicer, type ChildLike, type SpawnFn } from './run'

class FakeChild extends EventEmitter {
  pid = 4321
  stdout = new EventEmitter()
  stderr = new EventEmitter()
  killed: string[] = []
  kill(sig?: NodeJS.Signals) {
    this.killed.push(sig ?? 'SIGTERM')
    this.emit('close', null)
    return true
  }
}

function setup() {
  const child = new FakeChild()
  const spawned: Array<[string, string[]]> = []
  const spawn: SpawnFn = (file, args) => {
    spawned.push([file, args])
    return file === 'taskkill' ? ({ on: () => {}, kill: () => true } as ChildLike) : (child as unknown as ChildLike)
  }
  return { child, spawned, spawn }
}

const cmd = { file: 'orca', args: ['a'] }

describe('runSlicer', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('sucesso: devolve código 0 e o log', async () => {
    const { child, spawn } = setup()
    const p = runSlicer(cmd, { timeoutMs: 1000, spawn, platform: 'linux' })
    child.stdout.emit('data', Buffer.from('linha 1\nlinha 2\npar'))
    child.stderr.emit('data', 'aviso\r\n')
    child.stdout.emit('data', 'cial\n')
    child.emit('close', 0)
    expect(await p).toEqual({ code: 0, log: ['linha 1', 'linha 2', 'aviso', 'parcial'], timedOut: false, aborted: false })
  })

  it('guarda só as últimas 50 linhas', async () => {
    const { child, spawn } = setup()
    const p = runSlicer(cmd, { timeoutMs: 1000, spawn, platform: 'linux' })
    child.stdout.emit('data', Array.from({ length: 80 }, (_, i) => `l${i}`).join('\n') + '\n')
    child.emit('close', 0)
    const r = await p
    expect(r.log).toHaveLength(50)
    expect(r.log[0]).toBe('l30')
    expect(r.log[49]).toBe('l79')
  })

  it('código diferente de zero', async () => {
    const { child, spawn } = setup()
    const p = runSlicer(cmd, { timeoutMs: 1000, spawn, platform: 'linux' })
    child.emit('close', 3)
    expect((await p).code).toBe(3)
  })

  it('timeout mata o processo com SIGKILL', async () => {
    const { child, spawn } = setup()
    const p = runSlicer(cmd, { timeoutMs: 1000, spawn, platform: 'linux' })
    await vi.advanceTimersByTimeAsync(1000)
    const r = await p
    expect(r).toMatchObject({ code: -1, timedOut: true, aborted: false })
    expect(child.killed).toEqual(['SIGKILL'])
  })

  it('abort mata o processo', async () => {
    const { child, spawn } = setup()
    const ac = new AbortController()
    const p = runSlicer(cmd, { timeoutMs: 1000, signal: ac.signal, spawn, platform: 'linux' })
    ac.abort()
    expect(await p).toMatchObject({ aborted: true, timedOut: false })
    expect(child.killed).toEqual(['SIGKILL'])
  })

  it('no Windows usa taskkill /T /F', async () => {
    const { child, spawned, spawn } = setup()
    const ac = new AbortController()
    const p = runSlicer(cmd, { timeoutMs: 1000, signal: ac.signal, spawn, platform: 'win32' })
    ac.abort()
    expect(spawned[1]).toEqual(['taskkill', ['/PID', '4321', '/T', '/F']])
    child.emit('close', 1)
    expect((await p).aborted).toBe(true)
  })

  it('erro ao iniciar vira código -1 com mensagem no log', async () => {
    const { child, spawn } = setup()
    const p = runSlicer(cmd, { timeoutMs: 1000, spawn, platform: 'linux' })
    child.emit('error', new Error('ENOENT'))
    const r = await p
    expect(r.code).toBe(-1)
    expect(r.log[0]).toContain('ENOENT')
  })
})
