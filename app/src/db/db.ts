import Dexie, { type Table } from 'dexie'
import type { CostSettings, Filament, MarketSearch, PrinterProfile, Quote, SalesChannel } from '../domain/types'

export type Stored<T> = T & { dirty: 0 | 1 }

export const KINDS = ['printers', 'filaments', 'channels', 'settings', 'quotes', 'marketSearches'] as const
export type Kind = (typeof KINDS)[number]

export class PrintHubDB extends Dexie {
  printers!: Table<Stored<PrinterProfile>, string>
  filaments!: Table<Stored<Filament>, string>
  channels!: Table<Stored<SalesChannel>, string>
  settings!: Table<Stored<CostSettings>, string>
  quotes!: Table<Stored<Quote>, string>
  marketSearches!: Table<Stored<MarketSearch>, string>
  meta!: Table<{ key: string; value: string }, string>

  constructor(name = 'printhub') {
    super(name)
    const syncable = 'id, updatedAt, dirty'
    this.version(1).stores({
      printers: syncable,
      filaments: syncable,
      channels: syncable,
      settings: syncable,
      quotes: `${syncable}, status, createdAt`,
      marketSearches: `${syncable}, quoteId`,
      meta: 'key',
    })
  }
}

export const db = new PrintHubDB()
