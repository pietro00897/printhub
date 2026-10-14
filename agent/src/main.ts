import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCloud, type Cloud } from './cloud'
import { loadConfig, type AgentConfig } from './config'
import { installDomShim } from './domShim'
import { createJobLoop, type JobHandler, type JobLoop } from './jobs/loop'
import { handleMarket } from './jobs/market'
import { handleSlice } from './jobs/slice'
import { createLogger, pruneLogs, type Logger } from './log'
import { createBrowser } from './market/browser'
import { createMarketCache, rateLimiter } from './market/cache'
import { promptCredentials, type Credentials } from './prompt'
import { createSessionStorage } from './session'
import { createDetectDeps, detectCapabilities, type Detected } from './slicer/detect'

export interface CliArgs {
  headless: boolean
  login: boolean
  configPath: string
}

export function defaultConfigPath(platform: string = process.platform, execDir: string = process.cwd()): string {
  return platform === 'win32' ? join(execDir, 'agent.json') : '/etc/printhub-agent.json'
}

export function parseArgs(argv: string[], platform: string = process.platform, execDir: string = process.cwd()): CliArgs {
  const args: CliArgs = { headless: false, login: false, configPath: defaultConfigPath(platform, execDir) }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--headless') args.headless = true
    else if (a === '--login') args.login = true
    else if (a === '--config') {
      const v = argv[++i]
      if (!v) throw new Error('--config precisa de um caminho')
      args.configPath = v
    } else throw new Error(`Argumento desconhecido: ${a}`)
  }
  return args
}

export interface AgentDeps {
  args: CliArgs
  log: Pick<Logger, 'info' | 'warn' | 'error'>
  cloud: Pick<
    Cloud,
    | 'login'
    | 'isLoggedIn'
    | 'upsertAgent'
    | 'claim'
    | 'heartbeat'
    | 'finish'
    | 'fail'
    | 'presence'
    | 'requeueStale'
    | 'onJobInserted'
    | 'listOldOutputs'
    | 'removeFiles'
  >
  detect(): Promise<Detected>
  handlers: { slice: JobHandler; market: JobHandler }
  info: { platform: string; version: string }
  /** Pergunta e-mail e senha no terminal (usado só com `--login`). */
  promptLogin(): Promise<Credentials>
  /**
   * Gancho do login pela bandeja (sem `--headless`). A Task 7 passa a implementação;
   * enquanto ela não existir, o agente avisa e sai.
   */
  loginViaTray?: () => Promise<void>
  createLoop?: typeof createJobLoop
}

export interface StartedAgent {
  loop: JobLoop
  agentId: string
  capabilities: string[]
}

/** Compõe o agente: login → capacidades → registro → loop. Retorna `null` se não pôde iniciar. */
export async function startAgent(deps: AgentDeps): Promise<StartedAgent | null> {
  const { args, cloud, log } = deps

  if (args.login) {
    const { email, password } = await deps.promptLogin()
    await cloud.login(email, password)
    log.info('Login feito.')
  } else if (!(await cloud.isLoggedIn())) {
    if (args.headless) {
      log.error('O agente não está logado. Rode uma vez com --login para entrar e depois reinicie o serviço.')
      return null
    }
    if (!deps.loginViaTray) {
      log.error('O agente não está logado e o login pela bandeja ainda não está disponível. Rode com --login.')
      return null
    }
    await deps.loginViaTray()
    if (!(await cloud.isLoggedIn())) {
      log.error('O login não foi concluído.')
      return null
    }
  }

  const detected = await deps.detect()
  const agentId = await cloud.upsertAgent({
    platform: deps.info.platform,
    version: deps.info.version,
    capabilities: detected.capabilities,
    presets: detected.presets,
  })
  log.info(`Agente registrado (${agentId}).`)

  const loop = (deps.createLoop ?? createJobLoop)({
    cloud,
    handlers: deps.handlers,
    caps: detected.capabilities,
    log,
  })
  loop.start()
  return { loop, agentId, capabilities: detected.capabilities }
}

function readVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version?: string }
    return pkg.version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
}

export function createHandlers(
  config: AgentConfig,
  cloud: Cloud,
  cacheDir: string,
): { slice: JobHandler; market: JobHandler; browserCheck: () => Promise<boolean> } {
  const browser = createBrowser(config.market)
  const cache = createMarketCache(cacheDir)
  const limiter = rateLimiter()
  return {
    browserCheck: () => browser.check(),
    slice: async (job, signal) => {
      const r = await handleSlice(job, { cloud, config, signal })
      return { parsed: r.parsed, outputPath: r.outputPath, outputName: r.outputName, log: r.log.slice(-50) }
    },
    market: (job, signal) => handleMarket(job, { browser, cache, limiter, signal }),
  }
}

async function main(): Promise<void> {
  installDomShim()
  const args = parseArgs(process.argv.slice(2))
  const config = await loadConfig(args.configPath)
  const baseDir = dirname(args.configPath)
  const logDir = join(baseDir, 'logs')
  const log = createLogger(logDir)
  pruneLogs(logDir)
  log.info(`Agente "${config.name}" iniciado${args.headless ? ' (sem interface)' : ''}.`)

  const storage = createSessionStorage(join(baseDir, 'session.json'))
  const cloud = createCloud(config, storage, { agentIdPath: join(baseDir, 'agent-id') })
  const h = createHandlers(config, cloud, join(baseDir, 'market-cache'))

  const started = await startAgent({
    args,
    log,
    cloud,
    detect: () => detectCapabilities(config, createDetectDeps(log, h.browserCheck)),
    handlers: h,
    info: { platform: process.platform, version: readVersion() },
    promptLogin: () => promptCredentials(),
    // loginViaTray: Task 7 (bandeja + servidor de login local).
  })
  if (!started) process.exit(1)

  const shutdown = (): void => {
    log.info('Encerrando o agente.')
    void started.loop.stop().finally(() => process.exit(0))
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e))
    process.exit(1)
  })
}
