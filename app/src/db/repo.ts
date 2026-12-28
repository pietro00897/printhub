import type { Table } from 'dexie'
import { nowIso } from '../domain/ids'
import type { Syncable } from '../domain/types'
import { db as defaultDb, type PrintHubDB, type Stored } from './db'

export interface Repo<T extends Syncable> {
  list(): Promise<T[]>
  get(id: string): Promise<T | undefined>
  save(entity: T): Promise<T>
  // Lê a linha mais recente dentro da transação, aplica fn e grava. Devolve undefined se não existe.
  update(id: string, fn: (current: T) => T): Promise<T | undefined>
  remove(id: string): Promise<void>
}

function strip<T>(record: Stored<T>): T {
  const { dirty: _dirty, ...rest } = record
  return rest as T
}

/** Ordem por nome em pt-BR, sem diferenciar acento nem maiúscula; empate pelo id, para a ordem nunca variar. */
export function byName<T extends { id: string; name: string }>(a: T, b: T): number {
  return (a.name ?? '').localeCompare(b.name ?? '', 'pt-BR', { sensitivity: 'base', numeric: true }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

/** `order`: ordem estável de `list()` (sem ela, vem na ordem do id, que é aleatória para UUID). */
export function createRepo<T extends Syncable>(table: Table<Stored<T>, string>, order?: (a: T, b: T) => number): Repo<T> {
  return {
    async list() {
      const rows = (await table.toArray()).filter((r) => !r.deleted).map(strip)
      return order ? rows.sort(order) : rows
    },
    async get(id) {
      const r = await table.get(id)
      return r && !r.deleted ? strip(r) : undefined
    },
    async save(entity) {
      const record = { ...entity, updatedAt: nowIso(), dirty: 1 } as Stored<T>
      await table.put(record)
      return strip(record)
    },
    async update(id, fn) {
      return table.db.transaction('rw', table, async () => {
        const r = await table.get(id)
        if (!r || r.deleted) return undefined
        const current = strip(r)
        const next = fn(current)
        if (next === current) return current
        const record = { ...next, updatedAt: nowIso(), dirty: 1 } as Stored<T>
        await table.put(record)
        return strip(record)
      })
    },
    async remove(id) {
      await table.db.transaction('rw', table, async () => {
        const r = await table.get(id)
        if (r) await table.put({ ...r, deleted: true, updatedAt: nowIso(), dirty: 1 })
      })
    },
  }
}

export function repos(db: PrintHubDB) {
  return {
    printers: createRepo(db.printers, byName),
    filaments: createRepo(db.filaments),
    channels: createRepo(db.channels, byName),
    settings: createRepo(db.settings),
    quotes: createRepo(db.quotes),
    marketSearches: createRepo(db.marketSearches),
    projects: createRepo(db.projects),
    locations: createRepo(db.locations),
    spools: createRepo(db.spools),
    spoolEvents: createRepo(db.spoolEvents),
    printerLoads: createRepo(db.printerLoads),
    clients: createRepo(db.clients),
  }
}

export const repo = repos(defaultDb)
