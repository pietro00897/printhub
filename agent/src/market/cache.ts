import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { MarketSourceResult } from '../types'

export const CACHE_TTL_MS = 24 * 60 * 60 * 1000

export function normalizeKeywords(keywords: string): string {
  return keywords
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export interface CacheFs {
  readFile(path: string): Promise<string>
  writeFile(path: string, data: string): Promise<void>
  mkdir(path: string): Promise<void>
}

const defaultFs: CacheFs = {
  readFile: (p) => readFile(p, 'utf8'),
  writeFile: (p, d) => writeFile(p, d),
  mkdir: async (p) => {
    await mkdir(p, { recursive: true })
  },
}

export interface MarketCache {
  get(source: string, keywords: string): Promise<MarketSourceResult | null>
  set(source: string, keywords: string, result: MarketSourceResult): Promise<void>
}

/** Um arquivo JSON por (fonte, palavras normalizadas), com validade de 24 h. */
export function createMarketCache(
  dir: string,
  now: () => number = Date.now,
  fs: CacheFs = defaultFs,
  ttlMs = CACHE_TTL_MS,
): MarketCache {
  const file = (source: string, keywords: string) =>
    join(dir, `${source}-${createHash('sha1').update(normalizeKeywords(keywords)).digest('hex').slice(0, 16)}.json`)
  return {
    async get(source, keywords) {
      try {
        const entry = JSON.parse(await fs.readFile(file(source, keywords))) as { savedAt: number; result: MarketSourceResult }
        if (typeof entry.savedAt !== 'number' || now() - entry.savedAt >= ttlMs) return null
        return entry.result
      } catch {
        return null
      }
    },
    async set(source, keywords, result) {
      await fs.mkdir(dir)
      await fs.writeFile(file(source, keywords), JSON.stringify({ savedAt: now(), result }))
    },
  }
}

export interface LimiterClock {
  now(): number
  sleep(ms: number): Promise<void>
}

export const realClock: LimiterClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}

/** Garante um intervalo mínimo entre buscas. Chamadas simultâneas são enfileiradas. */
export function rateLimiter(minIntervalMs = 20_000, clock: LimiterClock = realClock): { wait(): Promise<void> } {
  let last: number | null = null
  let chain: Promise<void> = Promise.resolve()
  return {
    wait() {
      const run = chain.then(async () => {
        if (last !== null) {
          const remaining = minIntervalMs - (clock.now() - last)
          if (remaining > 0) await clock.sleep(remaining)
        }
        last = clock.now()
      })
      chain = run.catch(() => {})
      return run
    },
  }
}
