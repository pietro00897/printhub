import { describe, expect, it } from 'vitest'
import { createMarketCache, normalizeKeywords, rateLimiter, type CacheFs } from './cache'
import type { MarketSourceResult } from '../types'

const result: MarketSourceResult = {
  source: 'amazon',
  status: 'ok',
  summary: { minCents: 1, medianCents: 2, maxCents: 3, count: 3 },
  listings: [],
  fallbackUrl: 'u',
}

function memFs(): { fs: CacheFs; files: Map<string, string> } {
  const files = new Map<string, string>()
  return {
    files,
    fs: {
      readFile: async (p) => {
        const v = files.get(p)
        if (v === undefined) throw new Error('ENOENT')
        return v
      },
      writeFile: async (p, d) => void files.set(p, d),
      mkdir: async () => {},
    },
  }
}

describe('cache', () => {
  it('normaliza as palavras', () => {
    expect(normalizeKeywords('  Suporte  de Fone-ÁÉ ')).toBe('suporte de fone-ae')
  })
  it('acerta o cache com palavras equivalentes', async () => {
    const { fs } = memFs()
    const c = createMarketCache('/c', () => 1000, fs)
    expect(await c.get('amazon', 'PLA  branco')).toBeNull()
    await c.set('amazon', 'PLA  branco', result)
    expect(await c.get('amazon', 'pla branco')).toEqual(result)
    expect(await c.get('shopee', 'pla branco')).toBeNull()
  })
  it('expira depois de 24 h', async () => {
    const { fs } = memFs()
    let t = 0
    const c = createMarketCache('/c', () => t, fs)
    await c.set('amazon', 'x', result)
    t = 24 * 3600_000 - 1
    expect(await c.get('amazon', 'x')).toEqual(result)
    t = 24 * 3600_000
    expect(await c.get('amazon', 'x')).toBeNull()
  })
})

describe('rateLimiter', () => {
  it('espera o intervalo mínimo entre buscas', async () => {
    let t = 0
    const sleeps: number[] = []
    const clock = {
      now: () => t,
      sleep: async (ms: number) => {
        sleeps.push(ms)
        t += ms
      },
    }
    const l = rateLimiter(20_000, clock)
    await l.wait()
    t += 5_000
    await l.wait()
    t += 30_000
    await l.wait()
    expect(sleeps).toEqual([15_000])
  })
  it('enfileira chamadas simultâneas', async () => {
    let t = 0
    const sleeps: number[] = []
    const clock = { now: () => t, sleep: async (ms: number) => void (sleeps.push(ms), (t += ms)) }
    const l = rateLimiter(10, clock)
    await Promise.all([l.wait(), l.wait(), l.wait()])
    expect(sleeps).toEqual([10, 10])
  })
})
