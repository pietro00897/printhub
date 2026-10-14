import { spawn as nodeSpawn } from 'node:child_process'
import type { SlicerCommand } from './command'

export interface StreamLike {
  on(event: 'data', cb: (chunk: Buffer | string) => void): unknown
}

export interface ChildLike {
  pid?: number
  stdout?: StreamLike | null
  stderr?: StreamLike | null
  on(event: string, cb: (...args: never[]) => void): unknown
  kill(signal?: NodeJS.Signals): boolean
}

export type SpawnFn = (file: string, args: string[]) => ChildLike

export interface RunOptions {
  timeoutMs: number
  signal?: AbortSignal
  spawn?: SpawnFn
  platform?: string
}

export interface RunResult {
  /** Código de saída; -1 se o processo foi morto ou nem iniciou. */
  code: number
  /** Últimas 50 linhas de stdout/stderr. */
  log: string[]
  timedOut: boolean
  aborted: boolean
}

const LOG_LINES = 50

const defaultSpawn: SpawnFn = (file, args) => nodeSpawn(file, args, { windowsHide: true })

export async function runSlicer(cmd: SlicerCommand, opts: RunOptions): Promise<RunResult> {
  const spawn = opts.spawn ?? defaultSpawn
  const platform = opts.platform ?? process.platform
  const log: string[] = []
  const carry = { out: '', err: '' }

  const push = (line: string) => {
    if (line === '') return
    log.push(line)
    if (log.length > LOG_LINES) log.shift()
  }
  const feed = (key: 'out' | 'err') => (chunk: Buffer | string) => {
    const parts = (carry[key] + chunk.toString()).split(/\r?\n/)
    carry[key] = parts.pop() ?? ''
    parts.forEach(push)
  }

  return new Promise<RunResult>((resolve) => {
    const child = spawn(cmd.file, cmd.args)
    let timedOut = false
    let aborted = false
    let settled = false

    const kill = () => {
      if (platform === 'win32' && child.pid !== undefined) {
        try {
          spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'])
        } catch {
          child.kill('SIGKILL')
        }
      } else {
        child.kill('SIGKILL')
      }
    }

    const timer = setTimeout(() => {
      timedOut = true
      kill()
    }, opts.timeoutMs)
    const onAbort = () => {
      aborted = true
      kill()
    }
    if (opts.signal?.aborted) onAbort()
    else opts.signal?.addEventListener('abort', onAbort, { once: true })

    const done = (code: number) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      opts.signal?.removeEventListener('abort', onAbort)
      push(carry.out)
      push(carry.err)
      resolve({ code, log, timedOut, aborted })
    }

    child.stdout?.on('data', feed('out'))
    child.stderr?.on('data', feed('err'))
    child.on('error', ((e: Error) => {
      push(`Erro ao iniciar o fatiador: ${e.message}`)
      done(-1)
    }) as never)
    child.on('close', ((code: number | null) => done(code ?? -1)) as never)
  })
}
