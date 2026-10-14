import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from './config'
import { installDomShim } from './domShim'
import { createLogger, pruneLogs } from './log'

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

async function main(): Promise<void> {
  installDomShim()
  const args = parseArgs(process.argv.slice(2))
  const config = await loadConfig(args.configPath)
  const logDir = join(dirname(args.configPath), 'logs')
  const log = createLogger(logDir)
  pruneLogs(logDir)
  log.info(`Agente "${config.name}" iniciado${args.headless ? ' (sem interface)' : ''}.`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e))
    process.exit(1)
  })
}
