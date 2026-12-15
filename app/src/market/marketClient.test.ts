import { describe, expect, test, vi } from 'vitest'
import type { MarketSourceResult } from '../domain/types'
import { OfflineError, amazonSearchUrl, mergeResult, newMarketSearch, positionVsMarket, referenceMedian, searchMarket, with3d } from './marketClient'

const ml: MarketSourceResult = { source: 'mercadolivre', status: 'ok', summary: { minCents: 3000, medianCents: 5000, maxCents: 8000, count: 10 }, listings: [], fallbackUrl: 'https://ml' }
const shopee: MarketSourceResult = { source: 'shopee', status: 'ok', summary: { minCents: 2000, medianCents: 4000, maxCents: 6000, count: 8 }, listings: [], fallbackUrl: 'https://sh' }
const blocked: MarketSourceResult = { ...shopee, status: 'blocked', summary: null }

describe('searchMarket', () => {
  test('chama a função com as palavras-chave', async () => {
    const invoke = vi.fn().mockResolvedValue({ data: { sources: [ml] }, error: null })
    expect(await searchMarket('vaso', invoke, true)).toEqual([ml])
    expect(invoke).toHaveBeenCalledWith('market-search', { body: { keywords: 'vaso' } })
  })
  test('offline lança OfflineError sem chamar a rede', async () => {
    const invoke = vi.fn()
    await expect(searchMarket('vaso', invoke, false)).rejects.toBeInstanceOf(OfflineError)
    expect(invoke).not.toHaveBeenCalled()
  })
  test('erro da função é propagado', async () => {
    const invoke = vi.fn().mockResolvedValue({ data: null, error: new Error('boom') })
    await expect(searchMarket('vaso', invoke, true)).rejects.toThrow('boom')
  })
})

test('positionVsMarket com tolerância de 10%', () => {
  expect(positionVsMarket(4400, 5000)).toBe('below')
  expect(positionVsMarket(5400, 5000)).toBe('within')
  expect(positionVsMarket(5600, 5000)).toBe('above')
})

test('referenceMedian usa a mediana das fontes ok', () => {
  const amazon: MarketSourceResult = { ...ml, source: 'amazon', summary: { minCents: 1, medianCents: 6000, maxCents: 9000, count: 5 } }
  expect(referenceMedian([shopee])).toBe(4000)
  expect(referenceMedian([shopee, ml])).toBe(4500)
  expect(referenceMedian([shopee, ml, amazon])).toBe(5000)
  expect(referenceMedian([blocked])).toBeNull()
})

test('mergeResult substitui a fonte ou acrescenta', () => {
  const okShopee = { ...shopee, listings: [{ title: 'x', priceCents: 1, url: 'u' }] }
  expect(mergeResult([ml, blocked], okShopee)).toEqual([ml, okShopee])
  expect(mergeResult([ml], shopee)).toEqual([ml, shopee])
})

test('amazonSearchUrl codifica as palavras', () => {
  expect(amazonSearchUrl('suporte fone')).toBe('https://www.amazon.com.br/s?k=suporte%20fone')
})

test('newMarketSearch', () => {
  const s = newMarketSearch('vaso', [ml], 'q1')
  expect(s).toMatchObject({ keywords: 'vaso', quoteId: 'q1', results: [ml], deleted: false })
  expect(s.id).toBeTruthy()
})

test('with3d põe 3d na frente sem repetir', () => {
  expect(with3d(' vaso ')).toBe('3d vaso')
  expect(with3d('3D vaso')).toBe('3D vaso')
  expect(with3d('3d')).toBe('3d')
  expect(with3d('3dprinter')).toBe('3d 3dprinter')
  expect(with3d('   ')).toBe('')
})
