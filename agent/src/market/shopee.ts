import { parse } from 'node-html-parser'
import type { Listing } from '../types'
import { absoluteUrl, parseBrlCents } from './price'
import type { ParsedSearch } from './amazon'

export const SHOPEE_BASE = 'https://shopee.com.br'

// Igual à edge function (cloud/supabase/functions/_shared/market/shopee.ts).
export function shopeeSearchUrl(keywords: string): string {
  return `${SHOPEE_BASE}/search?keyword=${encodeURIComponent(keywords.trim())}`
}

/** Melhor esforço sobre o HTML renderizado. Sem itens → `blocked`. */
export function parseShopeeSearch(html: string): ParsedSearch {
  const root = parse(html)
  const items = root.querySelectorAll('.shopee-search-item-result__item')
  const listings: Listing[] = []
  for (const item of items) {
    const title = item.querySelector('[data-sqe="name"]')?.text.trim()
    const priceText = item.querySelector('.shopee-price')?.text
    const priceCents = priceText ? parseBrlCents(priceText) : null
    const href = item.querySelector('a')?.getAttribute('href')
    if (!title || priceCents === null || !href) continue
    const image = item.querySelector('img')?.getAttribute('src')
    listings.push({ title, priceCents, url: absoluteUrl(href, SHOPEE_BASE), ...(image ? { image } : {}) })
  }
  return { blocked: items.length === 0, listings }
}
