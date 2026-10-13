// Manter igual a app/src/domain/types.ts (Listing, PriceSummary, MarketSourceResult).
export interface Listing {
  title: string
  priceCents: number
  url: string
  image?: string
}

export interface PriceSummary {
  minCents: number
  medianCents: number
  maxCents: number
  count: number
}

export type MarketSource = 'mercadolivre' | 'shopee'

export interface MarketSourceResult {
  source: MarketSource
  status: 'ok' | 'blocked' | 'error' | 'empty'
  summary: PriceSummary | null
  listings: Listing[]
  fallbackUrl: string
  message?: string
}

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>
