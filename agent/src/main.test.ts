import { describe, expect, it, vi } from 'vitest'
import { parseArgs, startAgent, type AgentDeps } from './main'

describe('parseArgs', () => {
  it('usa os padrões por plataforma', () => {
    expect(parseArgs([], 'win32', 'C:\\agent').configPath).toMatch(/agent\.json$/)
    expect(parseArgs([], 'linux').configPath).toBe('/etc/printhub-agent.json')
  })
  it('lê as flags', () => {
    expect(parseArgs(['--headless', '--login', '--config', 'x.json'], 'linux')).toEqual({
      headless: true,
      login: true,
      configPath: 'x.json',
    })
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
    claim: vi.fn(), heartbeat: vi.fn(), finish: vi.fn(), fail: vi.fn(), presence: vi.fn(),
    requeueStale: vi.fn(), onJobInserted: vi.fn(), listOldOutputs: vi.fn(), removeFiles: vi.fn(),
  }
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const detect = vi.fn(async () => (order.push('detect'), { capabilities: ['slice:orca'], presets: { orca: { machine: ['m'], process: [], filament: [] } } }))
  const promptLogin = vi.fn(async () => ({ email: 'a@b.c', password: 'pw' }))
  const deps: AgentDeps = {
    args: { headless: false, login: false, configPath: 'x', ...over.args },
    log, cloud, detect,
    handlers: { slice: vi.fn(), market: vi.fn() },
    info: { platform: 'linux', version: '1.2.3' },
    promptLogin,
    createLoop: createLoop as unknown as AgentDeps['createLoop'],
  }
  return { deps, loop, createLoop, cloud, log, detect, promptLogin, order }
}

describe('startAgent', () => {
  it('logado: detecta, registra e inicia o loop', async () => {
    const t = agentDeps()
    const r = await startAgent(t.deps)
    expect(r?.agentId).toBe('agent-1')
    expect(t.cloud.upsertAgent).toHaveBeenCalledWith({
      platform: 'linux', version: '1.2.3', capabilities: ['slice:orca'],
      presets: { orca: { machine: ['m'], process: [], filament: [] } },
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
