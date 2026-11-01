import { describe, expect, it } from 'vitest'
import { discoverMoonraker } from './discover'

type Ifaces = NonNullable<Parameters<typeof discoverMoonraker>[0]['interfaces']>

const iface = (address: string, netmask: string, internal = false) => ({ address, netmask, family: 'IPv4' as const, internal, mac: '', cidr: null })
const lan = (address = '192.168.3.10', netmask = '255.255.255.0'): Ifaces => () => ({ eth0: [iface(address, netmask)] }) as never

const info = (hostname: string) => new Response(JSON.stringify({ result: { hostname } }), { status: 200 })

/** fetch falso: `hosts` mapeia "ip" ou "ip:porta" para o hostname devolvido; o resto recusa a conexão. */
function fakeFetch(hosts: Record<string, string>, seen: string[] = []) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(input))
    seen.push(`${init?.method ?? 'GET'} ${u.host}${u.pathname}`)
    const key = u.port ? `${u.hostname}:${u.port}` : u.hostname
    if (key in hosts) return info(hosts[key])
    throw new Error('ECONNREFUSED')
  }) as typeof fetch
}

describe('discoverMoonraker', () => {
  it('acha na porta 80 e devolve o host sem porta', async () => {
    const r = await discoverMoonraker({ hostname: 'mkspi', fetch: fakeFetch({ '192.168.3.20': 'mkspi' }), interfaces: lan() })
    expect(r).toEqual({ host: '192.168.3.20', others: [] })
  })

  it('acha na 7125 quando a 80 não responde', async () => {
    const r = await discoverMoonraker({ hostname: 'mkspi', fetch: fakeFetch({ '192.168.3.30:7125': 'mkspi' }), interfaces: lan() })
    expect(r).toEqual({ host: '192.168.3.30:7125', others: [] })
  })

  it('compara o hostname sem diferença de maiúsculas e ignora outro hostname', async () => {
    const f = fakeFetch({ '192.168.3.20': 'outra', '192.168.3.21': 'MKSPI' })
    expect(await discoverMoonraker({ hostname: 'mkspi', fetch: f, interfaces: lan() })).toEqual({ host: '192.168.3.21', others: [] })
    expect(await discoverMoonraker({ hostname: 'nada', fetch: f, interfaces: lan() })).toBeNull()
  })

  it('ignora resposta inválida, HTTP de erro e timeout', async () => {
    const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const ip = new URL(String(input)).hostname
      if (ip === '192.168.3.20') return new Response('<html>', { status: 200 })
      if (ip === '192.168.3.21') return new Response('{}', { status: 404 })
      if (ip === '192.168.3.22') return new Response(JSON.stringify({ result: {} }), { status: 200 })
      if (ip === '192.168.3.23') return new Promise<Response>((_, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('abort'))))
      throw new Error('x')
    }) as typeof fetch
    expect(await discoverMoonraker({ hostname: 'mkspi', fetch: f, interfaces: lan(), timeoutMs: 20 })).toBeNull()
  })

  it('só faz GET em /printer/info, sem API key, e não consulta o próprio IP', async () => {
    const seen: string[] = []
    const headers: Array<HeadersInit | undefined> = []
    const base = fakeFetch({}, seen)
    const f = ((i: RequestInfo | URL, init?: RequestInit) => {
      headers.push(init?.headers)
      return base(i, init)
    }) as typeof fetch
    await discoverMoonraker({ hostname: 'mkspi', fetch: f, interfaces: lan('192.168.3.10', '255.255.255.252') })
    // /30: 192.168.3.8/30 -> hosts .9 e .10 (o próprio); só o .9
    expect(new Set(seen)).toEqual(new Set(['GET 192.168.3.9/printer/info', 'GET 192.168.3.9:7125/printer/info']))
    expect(headers.every((h) => h === undefined || new Headers(h).get('x-api-key') === null)).toBe(true)
  })

  it('ignora loopback, link-local, CGNAT (Tailscale) e interfaces internas', async () => {
    const seen: string[] = []
    const interfaces: Ifaces = () =>
      ({
        lo: [iface('127.0.0.1', '255.0.0.0', true)],
        ll: [iface('169.254.1.5', '255.255.0.0')],
        ts: [iface('100.101.102.103', '255.192.0.0')],
        int: [iface('192.168.9.2', '255.255.255.252', true)],
        v6: [{ address: 'fe80::1', netmask: 'ffff::', family: 'IPv6', internal: false, mac: '', cidr: null, scopeid: 0 }],
      }) as never
    expect(await discoverMoonraker({ hostname: 'mkspi', fetch: fakeFetch({}, seen), interfaces })).toBeNull()
    expect(seen).toEqual([])
  })

  it('prefixo maior que /22 varre só o /24 do próprio IP; /22 varre tudo', async () => {
    const seen: string[] = []
    await discoverMoonraker({ hostname: 'x', ports: [80], fetch: fakeFetch({}, seen), interfaces: lan('10.1.5.7', '255.255.0.0') })
    expect(seen).toHaveLength(253)
    expect(seen.every((s) => s.startsWith('GET 10.1.5.'))).toBe(true)
    seen.length = 0
    await discoverMoonraker({ hostname: 'x', ports: [80], fetch: fakeFetch({}, seen), interfaces: lan('10.1.5.7', '255.255.252.0') })
    expect(seen).toHaveLength(1021) // 1022 hosts menos o próprio
    expect(seen).toContain('GET 10.1.4.1/printer/info')
    expect(seen).toContain('GET 10.1.7.254/printer/info')
  })

  it('respeita a concorrência', async () => {
    let now = 0
    let max = 0
    const f = (async () => {
      now++
      max = Math.max(max, now)
      await new Promise((r) => setTimeout(r, 2))
      now--
      throw new Error('x')
    }) as typeof fetch
    await discoverMoonraker({ hostname: 'x', ports: [80], fetch: f, interfaces: lan('192.168.3.10', '255.255.255.192'), concurrency: 5 })
    expect(max).toBe(5)
  })

  it('lista os duplicados em others, em ordem numérica', async () => {
    const f = fakeFetch({ '192.168.3.100': 'mkspi', '192.168.3.9:7125': 'mkspi', '192.168.3.50': 'mkspi' })
    const r = await discoverMoonraker({ hostname: 'mkspi', fetch: f, interfaces: lan() })
    expect(r).toEqual({ host: '192.168.3.9:7125', others: ['192.168.3.50', '192.168.3.100'] })
  })

  it('para no primeiro achado por IP (não tenta a 7125 se a 80 casou)', async () => {
    const seen: string[] = []
    await discoverMoonraker({ hostname: 'mkspi', fetch: fakeFetch({ '192.168.3.20': 'mkspi' }, seen), interfaces: lan(), concurrency: 1 })
    expect(seen).not.toContain('GET 192.168.3.20:7125/printer/info')
  })
})
