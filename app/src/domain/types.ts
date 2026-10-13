export interface Syncable {
  id: string
  updatedAt: string
  deleted: boolean
}

export interface PrinterProfile extends Syncable {
  name: string
  powerW: number
  purchaseCents: number
  lifeHours: number
  maintenanceCentsPerHour: number
}

export interface Filament extends Syncable {
  brand: string
  type: string
  colorName: string
  colorHex: string
  pricePaidCents: number
  spoolWeightG: number
  archived: boolean
}

export interface CostSettings extends Syncable {
  energyCentsPerKwh: number
  laborCentsPerHour: number
  failureRatePct: number
  marginPct: number
  packagingCents: number
  quoteValidityDays: number
  headerName: string
  headerContact: string
}

export interface SalesChannel extends Syncable {
  name: string
  commissionPct: number
  fixedFeeCents: number
}

export interface QuoteMaterial {
  filamentId: string
  grams: number
}

export type QuoteStatus = 'draft' | 'sent' | 'approved' | 'rejected'

export const STATUS_LABELS: Record<QuoteStatus, string> = {
  draft: 'Rascunho',
  sent: 'Enviado',
  approved: 'Aprovado',
  rejected: 'Recusado',
}

export interface QuoteOverrides {
  failureRatePct?: number
  marginPct?: number
}

export interface CalcBreakdown {
  filamentCents: number
  energyCents: number
  wearCents: number
  laborCents: number
  unitCostCents: number
  totalCostCents: number
  suggestedPriceCents: number
  finalPriceCents: number
  commissionCents: number
  profitCents: number
  effectiveMarginPct: number
}

export interface QuoteSnapshot {
  breakdown: CalcBreakdown
  printerName: string
  channelName: string
  materials: { label: string; grams: number; pricePerKgCents: number }[]
  energyCentsPerKwh: number
  laborCentsPerHour: number
  failureRatePct: number
  marginPct: number
}

export interface Quote extends Syncable {
  customer: string
  description: string
  quantity: number
  channelId: string
  printerId: string
  printHours: number
  laborHours: number
  packagingCents: number
  shippingCents: number
  materials: QuoteMaterial[]
  overrides: QuoteOverrides
  finalPriceCents: number | null
  status: QuoteStatus
  publicToken: string
  pdfUrl: string | null
  snapshot: QuoteSnapshot | null
  createdAt: string
}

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

export interface MarketSearch extends Syncable {
  quoteId: string | null
  keywords: string
  createdAt: string
  results: MarketSourceResult[]
}
