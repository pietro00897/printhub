import Dexie, { type Table } from 'dexie'
import type { CostSettings, Filament, MarketSearch, PrinterProfile, Project, Quote, SalesChannel } from '../domain/types'

export type Stored<T> = T & { dirty: 0 | 1 }

// Blob guardado como ArrayBuffer: fake-indexeddb e alguns WebViews não clonam Blob direito. Nunca sincroniza.
export interface LocalFile {
  id: string
  projectId: string
  mime: string
  data: ArrayBuffer
  createdAt: string
}

export const KINDS = ['printers', 'filaments', 'channels', 'settings', 'quotes', 'marketSearches', 'projects'] as const
export type Kind = (typeof KINDS)[number]

export class PrintHubDB extends Dexie {
  printers!: Table<Stored<PrinterProfile>, string>
  filaments!: Table<Stored<Filament>, string>
  channels!: Table<Stored<SalesChannel>, string>
  settings!: Table<Stored<CostSettings>, string>
  quotes!: Table<Stored<Quote>, string>
  marketSearches!: Table<Stored<MarketSearch>, string>
  projects!: Table<Stored<Project>, string>
  localFiles!: Table<LocalFile, string>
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
    this.version(2).stores({
      projects: `${syncable}, status, quoteId, createdAt`,
      localFiles: 'id, projectId',
    })
  }
}

export const db = new PrintHubDB()
