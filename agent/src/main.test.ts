import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBrowserLogin, parseArgs, startAgent, type AgentDeps } from './main'
import type { LoginServer } from './tray/loginServer'

describe('parseArgs', () => {
  it('usa os padrões por plataforma', () => {
    expect(parseArgs([], 'win32', 'C:\\agent').configPath).toMatch(/agent\.json$/)
    expect(parseArgs([], 'linux').configPath).toBe('/etc/printhub-agent.json')
  })
  it('lê as flags', () => {
    expect(parseArgs(['--headless', '--login', '--config', 'x.json'], 'linux')).toEqual({
      headless: true,
      login: true,
      downloadModel: false,
      configPath: 'x.json',
    })
  })
  it('lê --download-model', () => {
    expect(parseArgs(['--download-model'], 'linux').downloadModel).toBe(true)
  })
  it('rejeita argumento desconhecido', () => {
    expect(() => parseArgs(['--foo'])).toThrow('desconhecido')
  })
})

function agentDeps(over: { args?: Partial<AgentDeps['args']>; loggedIn?: boolean } = {}) {
  const loop = { start: vi.fn(), stop: vi.fn(), pause: vi.fn(), resume: vi.fn(), onState: vi.fn(), state: { kind: 'idle' as const, job: null } }
  const createLoop = vi.fn(() => loop)
  const order: string[] = []
  const cloud = {
    login: vi.fn(async () => void order.push('login')),
    isLoggedIn: vi.fn(async () => over.loggedIn ?? true),
    upsertAgent: vi.fn(async () => (order.push('upsert'), 'agent-1')),
    claim: vi.fn(), heartbeat: vi.fn(), finish: vi.fn(), fail: vi.fn(), release: vi.fn(), presence: vi.fn(),
    requeueStale: vi.fn(), onJobInserted: vi.fn(), listOldOutputs: vi.fn(), removeFiles: vi.fn(),
  }
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const detect = vi.fn(async () => (order.push('detect'), { capabilities: ['slice:orca'], presets: { orca: { machine: ['m'], process: [], filament: [] } } }))
  const promptLogin = vi.fn(async () => ({ email: 'a@b.c', password: 'pw' }))
  const deps: AgentDeps = {
    args: { headless: false, login: false, downloadModel: false, configPath: 'x', ...over.args },
    log, cloud, detect,
    handlers: { slice: vi.fn(), market: vi.fn() },
    info: { platform: 'linux', version: '1.2.3' },
    promptLogin,
    createLoop: createLoop as unknown as AgentDeps['createLoop'],
  }
  return { deps, loop, createLoop, cloud, log, detect, promptLogin, order }
}

describe('startAgent com impressoras', () => {
  it('publica as impressoras no registro e inicia o runtime depois', async () => {
    const t = agentDeps()
    const published = [{ printerId: 'p1', driver: 'moonraker', capabilities: ['pause', 'homeAxes'], cameraStreamUrl: null }]
    const printers = { published, start: vi.fn(() => void t.order.push('printers')), stop: vi.fn() }
    await startAgent({ ...t.deps, printers })
    expect(t.cloud.upsertAgent).toHaveBeenCalledWith(expect.objectContaining({ printers: published }))
    expect(t.order).toEqual(['detect', 'upsert', 'printers'])
  })
})

describe('startAgent sem impressoras', () => {
  it('publica printers: [] (limpa a lista antiga no app)', async () => {
    const t = agentDeps()
    await startAgent(t.deps)
    expect(t.cloud.upsertAgent).toHaveBeenCalledWith(expect.objectContaining({ printers: [] }))
  })
})

describe('startAgent', () => {
  it('logado: detecta, registra e inicia o loop', async () => {
    const t = agentDeps()
    const r = await startAgent(t.deps)
    expect(r?.agentId).toBe('agent-1')
    expect(t.cloud.upsertAgent).toHaveBeenCalledWith({
      platform: 'linux', version: '1.2.3', capabilities: ['slice:orca'],
      presets: { orca: { machine: ['m'], process: [], filament: [] } },
      printers: [],
    })
    expect(t.createLoop).toHaveBeenCalledWith(expect.objectContaining({ caps: ['slice:orca'] }))
    expect(t.loop.start).toHaveBeenCalledTimes(1)
    expect(t.order).toEqual(['detect', 'upsert'])
    expect(t.promptLogin).not.toHaveBeenCalled()
  })

  it('--login: pede as credenciais, entra e termina sem iniciar o loop', async () => {
    const t = agentDeps({ args: { login: true }, loggedIn: false })
    expect(await startAgent(t.deps)).toBeNull()
    expect(t.cloud.login).toHaveBeenCalledWith('a@b.c', 'pw')
    expect(t.order).toEqual(['login'])
    expect(t.loop.start).not.toHaveBeenCalled()
  })

  it('--headless sem login: erro orientando --login, não inicia', async () => {
    const t = agentDeps({ args: { headless: true }, loggedIn: false })
    expect(await startAgent(t.deps)).toBeNull()
    expect(t.log.error).toHaveBeenCalledWith(expect.stringContaining('--login'))
    expect(t.promptLogin).not.toHaveBeenCalled()
    expect(t.loop.start).not.toHaveBeenCalled()
    expect(t.cloud.upsertAgent).not.toHaveBeenCalled()
  })

  it('sem --headless e sem login usa o gancho da bandeja', async () => {
    const t = agentDeps({ loggedIn: false })
    t.cloud.isLoggedIn.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    const loginViaTray = vi.fn(async () => {})
    await startAgent({ ...t.deps, loginViaTray })
    expect(loginViaTray).toHaveBeenCalled()
    expect(t.loop.start).toHaveBeenCalled()
  })

  it('sem gancho da bandeja avisa e não inicia', async () => {
    const t = agentDeps({ loggedIn: false })
    expect(await startAgent(t.deps)).toBeNull()
    expect(t.log.error).toHaveBeenCalled()
  })
})

describe('createBrowserLogin', () => {
  afterEach(() => vi.useRealTimers())

  function fakeServer(name: string) {
    let resolve!: () => void
    let reject!: (e: Error) => void
    const done = new Promise<void>((res, rej) => ((resolve = res), (reject = rej)))
    done.catch(() => {})
    const close = vi.fn(async () => reject(new Error('Servidor de login fechado.')))
    const server: LoginServer = { url: `http://127.0.0.1/${name}`, done, close }
    return { server, resolve, close }
  }

  function setup(timeoutMs?: number) {
    const servers: ReturnType<typeof fakeServer>[] = []
    const startServer = vi.fn(async () => {
      const f = fakeServer(`s${servers.length}`)
      servers.push(f)
      return f.server
    })
    const open = vi.fn()
    const login = createBrowserLogin({ startServer, open, login: vi.fn(), log: { info: vi.fn() }, timeoutMs })
    return { servers, open, login, startServer }
  }

  it('abre a página, espera o login e fecha o servidor', async () => {
    const t = setup()
    const p = t.login()
    await vi.waitFor(() => expect(t.open).toHaveBeenCalledWith('http://127.0.0.1/s0'))
    t.servers[0].resolve()
    await p
    expect(t.servers[0].close).toHaveBeenCalledTimes(1)
  })

  it('um novo pedido fecha o servidor anterior', async () => {
    const t = setup()
    const first = t.login()
    await vi.waitFor(() => expect(t.open).toHaveBeenCalledTimes(1))
    const second = t.login()
    await expect(first).rejects.toThrow('Servidor de login fechado.')
    expect(t.servers[0].close).toHaveBeenCalled()
    await vi.waitFor(() => expect(t.open).toHaveBeenCalledTimes(2))
    t.servers[1].resolve()
    await second
    expect(t.servers[1].close).toHaveBeenCalledTimes(1)
  })

  it('pedidos simultâneos não deixam servidor aberto', async () => {
    const t = setup()
    const a = t.login()
    const b = t.login()
    await expect(a).rejects.toThrow()
    await vi.waitFor(() => expect(t.open).toHaveBeenCalledTimes(2))
    t.servers[1].resolve()
    await b
    expect(t.servers.every((s) => s.close.mock.calls.length >= 1)).toBe(true)
  })

  it('expira em 10 minutos: fecha o servidor e rejeita em pt-BR', async () => {
    vi.useFakeTimers()
    const t = setup()
    const p = t.login()
    const assertion = expect(p).rejects.toThrow('O login pelo navegador expirou (10 minutos)')
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000)
    await assertion
    expect(t.servers[0].close).toHaveBeenCalledTimes(1)
  })
})
