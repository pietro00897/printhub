import { describe, expect, it } from 'vitest'
import type { JobRow } from '../cloud'
import { handleMarket, type MarketDeps } from './market'
import type { MarketSourceResult } from '../types'

const job = (payload: Record<string, unknown>): JobRow => ({
  id: 'j1', owner_id: 'o', kind: 'market', status: 'running', requires: 'market:amazon',
  payload, result: null, error: null, agent_id: 'a', attempts: 1, created_at: '',
})

const card = (n: number, price: string) =>
  `<div data-component-type="s-search-result"><h2><a href="/p${n}">Item ${n}</a></h2><span class="a-price"><span class="a-offscreen">${price}</span></span></div>`

function deps(html: () => Promise<string>) {
  const store = new Map<string, MarketSourceResult>()
  const urls: string[] = []
  let waits = 0
  const d: MarketDeps = {
    browser: { fetchHtml: async (url) => (urls.push(url), html()) },
    cache: {
      get: async (s, k) => store.get(`${s}|${k}`) ?? null,
      set: async (s, k, r) => void store.set(`${s}|${k}`, r),
    },
    limiter: { wait: async () => void waits++ },
  }
  return { d, store, urls, waits: () => waits }
}

describe('handleMarket', () => {
  it('ok: resumo, anúncios e cache', async () => {
    const x = deps(async () => `<html>${card(1, 'R$ 10,00')}${card(2, 'R$ 20,00')}${card(3, 'R$ 30,00')}</html>`)
    const r = await handleMarket(job({ source: 'amazon', keywords: 'pla branco' }), x.d)
    expect(r.status).toBe('ok')
    expect(r.summary).toEqual({ minCents: 1000, medianCents: 2000, maxCents: 3000, count: 3 })
    expect(r.listings).toHaveLength(3)
    expect(r.fallbackUrl).toBe('https://www.amazon.com.br/s?k=pla%20branco')
    expect(x.store.size).toBe(1)
    // segunda vez vem do cache, sem navegador
    await handleMarket(job({ source: 'amazon', keywords: 'pla branco' }), x.d)
    expect(x.urls).toHaveLength(1)
    expect(x.waits()).toBe(1)
  })
  it('limita a 20 anúncios', async () => {
    const x = deps(async () => `<html>${Array.from({ length: 30 }, (_, i) => card(i, 'R$ 10,00')).join('')}</html>`)
    const r = await handleMarket(job({ source: 'amazon', keywords: 'a' }), x.d)
    expect(r.listings).toHaveLength(20)
  })
  it('bloqueado não é falha e não vai para o cache', async () => {
    const x = deps(async () => '<form action="/errors/validateCaptcha"></form>')
    const r = await handleMarket(job({ source: 'amazon', keywords: 'a' }), x.d)
    expect(r).toMatchObject({ status: 'blocked', summary: null, listings: [] })
    expect(x.store.size).toBe(0)
  })
  it('erro do navegador vira status error', async () => {
    const x = deps(async () => {
      throw new Error('Timeout 30000ms')
    })
    const r = await handleMarket(job({ source: 'shopee', keywords: 'a' }), x.d)
    expect(r).toMatchObject({ source: 'shopee', status: 'error', message: 'Timeout 30000ms' })
    expect(r.fallbackUrl).toBe('https://shopee.com.br/search?keyword=a')
  })
  it('rejeita payload inválido', async () => {
    const x = deps(async () => '')
    await expect(handleMarket(job({ source: 'ml', keywords: 'a' }), x.d)).rejects.toThrow('fonte')
    await expect(handleMarket(job({ source: 'amazon' }), x.d)).rejects.toThrow('keywords')
  })
})
