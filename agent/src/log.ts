import { appendFileSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

export interface Logger {
  info(msg: string): void
  warn(msg: string): void
  error(msg: string): void
}

const DAY_MS = 24 * 60 * 60 * 1000
const FILE_RE = /^agent-(\d{4})-(\d{2})-(\d{2})\.log$/

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

export function logFileName(d: Date): string {
  return `agent-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.log`
}

export function createLogger(
  dir: string,
  now: () => Date = () => new Date(),
  sink: (line: string) => void = (line) => console.log(line),
): Logger {
  mkdirSync(dir, { recursive: true })
  const write = (level: string, msg: string) => {
    const d = now()
    const line = `${d.toISOString()} [${level}] ${msg}`
    appendFileSync(join(dir, logFileName(d)), `${line}\n`)
    sink(line)
  }
  return {
    info: (msg) => write('INFO', msg),
    warn: (msg) => write('WARN', msg),
    error: (msg) => write('ERRO', msg),
  }
}

/** Apaga os logs `agent-*.log` com mais de `days` dias. Retorna quantos apagou. */
export function pruneLogs(dir: string, now: Date = new Date(), days = 7): number {
  let removed = 0
  const limit = now.getTime() - days * DAY_MS
  for (const file of readdirSync(dir)) {
    if (!FILE_RE.test(file)) continue
    const path = join(dir, file)
    if (statSync(path).mtimeMs < limit) {
      unlinkSync(path)
      removed++
    }
  }
  return removed
}
