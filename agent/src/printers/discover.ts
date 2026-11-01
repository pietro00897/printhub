import { networkInterfaces } from 'node:os'
import type { FetchFn } from './types'

export interface DiscoverOptions {
  /** Hostname que o Moonraker informa em /printer/info (sem diferença de maiúsculas). */
  hostname: string
  ports?: number[]
  timeoutMs?: number
  concurrency?: number
  fetch?: FetchFn
  interfaces?: typeof networkInterfaces
}

export interface Discovered {
  /** IP, com `:porta` quando não é a 80. */
  host: string
  /** Outros IPs com o mesmo hostname, para o aviso no log. */
  others: string[]
}

const toInt = (ip: string): number => ip.split('.').reduce((n, p) => n * 256 + Number(p), 0)
const toIp = (n: number): string => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join('.')
const inRange = (n: number, base: string, bits: number): boolean => Math.floor(n / 2 ** (32 - bits)) === Math.floor(toInt(base) / 2 ** (32 - bits))

/** Os IPs a varrer: sub-redes de /22 a /30 inteiras; maiores que isso, só o /24 do próprio IP. */
function candidates(ifaces: ReturnType<typeof networkInterfaces>): string[] {
  const own = new Set<number>()
  const ips = new Set<number>()
  for (const list of Object.values(ifaces)) {
    for (const i of list ?? []) {
      if (i.family !== 'IPv4' || i.internal) continue
      const addr = toInt(i.address)
      // loopback, link-local e CGNAT (Tailscale) não são a rede da impressora
      if (inRange(addr, '127.0.0.0', 8) || inRange(addr, '169.254.0.0', 16) || inRange(addr, '100.64.0.0', 10)) continue
      own.add(addr)
      const bits = toInt(i.netmask).toString(2).replace(/0+$/, '').length
      if (bits > 30) continue
      const prefix = bits >= 22 ? bits : 24
      const size = 2 ** (32 - prefix)
      const network = Math.floor(addr / size) * size
      for (let n = network + 1; n < network + size - 1; n++) ips.add(n)
    }
  }
  return [...ips].filter((n) => !own.has(n)).sort((a, b) => a - b).map(toIp)
}

/** Procura na rede local a impressora Moonraker com o hostname dado. Só GET /printer/info, sem API key. */
export async function discoverMoonraker(opts: DiscoverOptions): Promise<Discovered | null> {
  const doFetch: FetchFn = opts.fetch ?? fetch
  const ports = opts.ports ?? [80, 7125]
  const timeoutMs = opts.timeoutMs ?? 1500
  const concurrency = Math.max(1, opts.concurrency ?? 32)
  const wanted = opts.hostname.trim().toLowerCase()
  const ips = candidates((opts.interfaces ?? networkInterfaces)())

  const tasks = ips.flatMap((ip) => ports.map((port) => ({ ip, port })))
  const found = new Map<string, string>()
  let next = 0

  async function matches(ip: string, port: number): Promise<boolean> {
    try {
      const res = await doFetch(`http://${ip}${port === 80 ? '' : `:${port}`}/printer/info`, { signal: AbortSignal.timeout(timeoutMs) })
      if (!res.ok) return false
      const body: any = await res.json()
      const name = body?.result?.hostname
      return typeof name === 'string' && name.trim().toLowerCase() === wanted
    } catch {
      return false
    }
  }

  async function worker(): Promise<void> {
    while (next < tasks.length) {
      const { ip, port } = tasks[next++]
      if (found.has(ip)) continue
      if (await matches(ip, port)) found.set(ip, port === 80 ? ip : `${ip}:${port}`)
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker))
  if (found.size === 0) return null
  const hosts = [...found.entries()].sort((a, b) => toInt(a[0]) - toInt(b[0])).map(([, host]) => host)
  return { host: hosts[0], others: hosts.slice(1) }
}
