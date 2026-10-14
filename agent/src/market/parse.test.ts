import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseAmazonSearch } from './amazon'
import { parseBrlCents } from './price'
import { parseShopeeSearch } from './shopee'
import { summarize } from './stats'

const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8')

describe('parseBrlCents', () => {
  it('lê o formato brasileiro', () => {
    expect(parseBrlCents('R$ 1.234,56')).toBe(123456)
    expect(parseBrlCents('R$ 89,90')).toBe(8990)
    expect(parseBrlCents('R$ 12')).toBe(1200)
    expect(parseBrlCents('grátis')).toBeNull()
  })
})

describe('parseAmazonSearch', () => {
  it('extrai os cards com preço e ignora os sem preço', () => {
    const r = parseAmazonSearch(fixture('amazon-ok.html'))
    expect(r.blocked).toBe(false)
    expect(r.listings).toEqual([
      {
        title: 'Filamento PLA 1kg Branco',
        priceCents: 8990,
        url: 'https://www.amazon.com.br/Filamento-PLA-1kg/dp/B0AAA/ref=sr_1_1',
        image: 'https://m.media-amazon.com/images/a.jpg',
      },
      { title: 'Filamento PETG 1kg', priceCents: 123456, url: 'https://www.amazon.com.br/Filamento-PETG/dp/B0BBB', image: 'https://m.media-amazon.com/images/b.jpg' },
    ])
  })
  it('detecta o captcha', () => {
    const r = parseAmazonSearch(fixture('amazon-captcha.html'))
    expect(r).toEqual({ blocked: true, listings: [] })
  })
  it('sem cards = bloqueado', () => {
    expect(parseAmazonSearch('<html><body>oi</body></html>').blocked).toBe(true)
  })
})

describe('parseShopeeSearch', () => {
  it('extrai os itens', () => {
    const r = parseShopeeSearch(fixture('shopee-ok.html'))
    expect(r.blocked).toBe(false)
    expect(r.listings.map((l) => [l.title, l.priceCents, l.url])).toEqual([
      ['Filamento PLA 1kg', 7990, 'https://shopee.com.br/Filamento-PLA-1kg-i.1.2'],
      ['Filamento PETG 1kg', 109900, 'https://shopee.com.br/Filamento-PETG-i.3.4'],
    ])
    expect(r.listings[0].image).toContain('susercontent')
  })
  it('sem itens = bloqueado', () => {
    expect(parseShopeeSearch(fixture('shopee-empty.html'))).toEqual({ blocked: true, listings: [] })
  })
})

describe('summarize (cópia)', () => {
  it('descarta outliers', () => {
    expect(summarize([100, 110, 120, 130, 10000])?.count).toBe(4)
    expect(summarize([])).toBeNull()
  })
})
