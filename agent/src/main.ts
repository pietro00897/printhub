import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCloud, type Cloud } from './cloud'
import { loadConfig, type AgentConfig } from './config'
import { installDomShim } from './domShim'
import { createJobLoop, type JobHandler, type JobLoop } from './jobs/loop'
import { handleMarket } from './jobs/market'
import { handleSlice } from './jobs/slice'
import { downloadModel } from './ai/model'
import { createLogger, pruneLogs, type Logger } from './log'
import { createBrowser } from './market/browser'
import { createMarketCache, rateLimiter } from './market/cache'
import { createTray, openWith, type Tray } from './tray/tray'
import { startLoginServer, type LoginServer } from './tray/loginServer'
import { createPrinterRuntime, type PrinterRuntime } from './printers/runtime'
import { createStartup } from './startup'
import { promptCredentials, type Credentials } from './prompt'
import { createSessionStorage } from './session'
import { createDetectDeps, detectCapabilities, type Detected } from './slicer/detect'

export interface CliArgs {
  headless: boolean
  login: boolean
  downloadModel: boolean
  configPath: string
}

export function defaultConfigPath(platform: string = process.platform, execDir: string = process.cwd()): string {
  return platform === 'win32' ? join(execDir, 'agent.json') : '/etc/printhub-agent.json'
}

export function parseArgs(argv: string[], platform: string = process.platform, execDir: string = process.cwd()): CliArgs {
  const args: CliArgs = { headless: false, login: false, downloadModel: false, configPath: defaultConfigPath(platform, execDir) }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--headless') args.headless = true
    else if (a === '--login') args.login = true
    else if (a === '--download-model') args.downloadModel = true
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
    | 'release'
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
   * Gancho do login pela bandeja (sem `--headless`): abre a página local e resolve quando o login terminar.
   */
  loginViaTray?: () => Promise<void>
  createLoop?: typeof createJobLoop
  /** Impressoras (Fase 3): publicadas em `agents.printers` e iniciadas depois do registro. */
  printers?: PrinterRuntime
}

export interface StartedAgent {
  loop: JobLoop
  agentId: string
  capabilities: string[]
  printers?: PrinterRuntime
}

/**
 * Compõe o agente: login → capacidades → registro → loop.
 * Retorna `null` se não pôde iniciar, ou se `--login` terminou o login (nesse caso o processo deve sair com 0).
 */
export async function startAgent(deps: AgentDeps): Promise<StartedAgent | null> {
  const { args, cloud, log } = deps

  if (args.login) {
    const { email, password } = await deps.promptLogin()
    await cloud.login(email, password)
    log.info('Login feito. Agora inicie o agente (ou o serviço).')
    return null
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
    // sempre publica (`[]` sem impressoras): tirar a última impressora da config limpa a lista no app
    printers: deps.printers ? deps.printers.published : [],
  })
  log.info(`Agente registrado (${agentId}).`)

  const loop = (deps.createLoop ?? createJobLoop)({
    cloud,
    handlers: deps.handlers,
    caps: detected.capabilities,
    log,
  })
  loop.start()
  deps.printers?.start()
  return { loop, agentId, capabilities: detected.capabilities, printers: deps.printers }
}

export interface BrowserLoginDeps {
  startServer(login: (email: string, password: string) => Promise<void>): Promise<LoginServer>
  open(url: string): void
  login(email: string, password: string): Promise<void>
  log: Pick<Logger, 'info'>
  timeoutMs?: number
}

const LOGIN_TIMEOUT_MS = 10 * 60 * 1000

/**
 * Login pela página local no navegador. Só um servidor fica de pé por vez: um novo pedido fecha o anterior,
 * e se ninguém entrar em 10 minutos o servidor é fechado e o login rejeita.
 */
export function createBrowserLogin(deps: BrowserLoginDeps): () => Promise<void> {
  let active: Promise<LoginServer> | null = null
  return async () => {
    const previous = active
    const mine = deps.startServer(deps.login)
    active = mine
    if (previous) await (await previous.catch(() => null))?.close()
    const server = await mine
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('O login pelo navegador expirou (10 minutos). Tente novamente.')),
        deps.timeoutMs ?? LOGIN_TIMEOUT_MS,
      )
    })
    try {
      deps.log.info('Abrindo a página de login no navegador.')
      deps.open(server.url)
      await Promise.race([server.done, timeout])
    } finally {
      clearTimeout(timer)
      if (active === mine) active = null
      await server.close()
    }
  }
}

function readVersion(): string {
  try {
    // No pacote, o package.json fica ao lado do agent.mjs; no código-fonte, um nível acima.
    for (const rel of ['./package.json', '../package.json']) {
      try {
        const pkg = JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8')) as { version?: string }
        if (pkg.version) return pkg.version
      } catch {
        // tenta o próximo
      }
    }
    return '0.0.0'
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
      return {
        result: { parsed: r.parsed, outputPath: r.outputPath, outputName: r.outputName, log: r.log.slice(-50) },
        cleanup: r.cleanup,
      }
    },
    market: async (job, signal) => ({ result: await handleMarket(job, { browser, cache, limiter, signal }) }),
  }
}

/** Abre uma URL no navegador padrão. */
function openBrowser(url: string): void {
  const [cmd, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '""', url.replace(/&/g, '^&')]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]]
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore' })
  child.on('error', () => {})
  child.unref()
}

async function main(): Promise<void> {
  installDomShim()
  const args = parseArgs(process.argv.slice(2))
  const config = await loadConfig(args.configPath)
  // No Windows tudo fica ao lado do agent.json; no Pi (systemd) o estado vai para o StateDirectory.
  const baseDir = process.env.STATE_DIRECTORY?.split(':')[0] || dirname(args.configPath)
  const logDir = join(baseDir, 'logs')
  const log = createLogger(logDir)
  pruneLogs(logDir)
  if (args.downloadModel) {
    const dest = config.ai.modelPath ?? join(baseDir, 'models', 'failure.onnx')
    log.info(`Baixando o modelo de IA para ${dest}...`)
    await downloadModel({ url: config.ai.modelUrl, sha256: config.ai.modelSha256, dest })
    log.info('Modelo baixado e conferido.')
    process.exit(0)
  }
  log.info(`Agente "${config.name}" iniciado${args.headless ? ' (sem interface)' : ''}.`)

  const storage = createSessionStorage(join(baseDir, 'session.json'))
  const cloud = createCloud(config, storage, { agentIdPath: join(baseDir, 'agent-id') })
  const h = createHandlers(config, cloud, join(baseDir, 'market-cache'))

  const printers =
    config.printers.length > 0
      ? createPrinterRuntime(config.printers, cloud, log, undefined, {
          config: config.ai,
          modelPath: config.ai.modelPath ?? join(baseDir, 'models', 'failure.onnx'),
          supabaseUrl: config.supabaseUrl,
          settingsFile: join(baseDir, 'ai-settings.json'),
        })
      : undefined

  const loginViaBrowser = createBrowserLogin({
    startServer: startLoginServer,
    open: openBrowser,
    login: (email, password) => cloud.login(email, password),
    log,
  })

  const started = await startAgent({
    args,
    log,
    cloud,
    detect: () => detectCapabilities(config, createDetectDeps(log, h.browserCheck)),
    handlers: h,
    info: { platform: process.platform, version: readVersion() },
    promptLogin: () => promptCredentials(),
    loginViaTray: loginViaBrowser,
    printers,
  })
  if (!started) process.exit(args.login ? 0 : 1)

  let tray: Tray | null = null
  const shutdown = (): void => {
    log.info('Encerrando o agente.')
    void (tray?.close() ?? Promise.resolve())
      .catch(() => {})
      .then(() => started.printers?.stop())
      .then(() => started.loop.stop())
      .finally(() => process.exit(0))
  }

  if (!args.headless) {
    try {
      const loop = started.loop
      const startup = createStartup({
        appData: process.env.APPDATA ?? '',
        nodeExe: process.execPath,
        agentScript: process.argv[1] ?? 'agent.mjs',
      })
      const opener = process.platform === 'win32' ? { logs: 'explorer', config: 'notepad' } : { logs: 'xdg-open', config: 'xdg-open' }
      tray = await createTray(loop.state, process.platform === 'win32' && (await startup.isEnabled()), {
        togglePause: () => (loop.state.kind === 'paused' ? loop.resume() : loop.pause()),
        openLogs: () => openWith(opener.logs, logDir),
        openConfig: () => openWith(opener.config, args.configPath),
        relogin: () => {
          loginViaBrowser().catch((e: unknown) => log.error(`Login falhou: ${e instanceof Error ? e.message : String(e)}`))
        },
        toggleStartup: async () => {
          if (process.platform !== 'win32') return false
          return startup.toggle()
        },
        quit: shutdown,
      })
      loop.onState((s) => tray?.update(s))
    } catch (e) {
      log.warn(`Não consegui criar o ícone da bandeja: ${e instanceof Error ? e.message : String(e)}`)
    }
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
