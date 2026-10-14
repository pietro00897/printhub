import { parse } from 'node-html-parser'
import type { Listing } from '../types'
import { absoluteUrl, parseBrlCents } from './price'

export const AMAZON_BASE = 'https://www.amazon.com.br'

export function amazonSearchUrl(keywords: string): string {
  return `${AMAZON_BASE}/s?k=${encodeURIComponent(keywords.trim())}`
}

export interface ParsedSearch {
  blocked: boolean
  listings: Listing[]
}

export function parseAmazonSearch(html: string): ParsedSearch {
  const root = parse(html)
  const captcha =
    root.querySelector('form[action*="/errors/validateCaptcha"]') !== null ||
    /digite os caracteres/i.test(root.text)
  const cards = root.querySelectorAll('[data-component-type="s-search-result"]')
  const listings: Listing[] = []
  for (const card of cards) {
    const title = card.querySelector('h2')?.text.trim()
    const priceText = card.querySelector('.a-price .a-offscreen')?.text
    const priceCents = priceText ? parseBrlCents(priceText) : null
    const href = card.querySelector('h2 a')?.getAttribute('href') ?? card.querySelector('a.a-link-normal')?.getAttribute('href')
    if (!title || priceCents === null || !href) continue
    const image = card.querySelector('img.s-image')?.getAttribute('src')
    listings.push({ title, priceCents, url: absoluteUrl(href, AMAZON_BASE), ...(image ? { image } : {}) })
  }
  return { blocked: captcha || cards.length === 0, listings }
}
