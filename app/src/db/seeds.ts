import type { Table } from 'dexie'
import type { CostSettings, Filament, Location, PrinterProfile, SalesChannel, Syncable } from '../domain/types'
import type { PrintHubDB, Stored } from './db'

// Data antiga: qualquer edição real (local ou vinda da nuvem) sempre vence o seed.
const EPOCH = '1970-01-01T00:00:00.000Z'
export const SETTINGS_ID = 'singleton'

export const SEED_PRINTERS: PrinterProfile[] = [
  { id: 'seed-printer-ad5x', name: 'Flashforge AD5X', powerW: 120, purchaseCents: 300000, lifeHours: 5000, maintenanceCentsPerHour: 50, slicer: 'orca-flashforge', updatedAt: EPOCH, deleted: false },
  { id: 'seed-printer-n4pro', name: 'Elegoo Neptune 4 Pro', powerW: 150, purchaseCents: 200000, lifeHours: 5000, maintenanceCentsPerHour: 50, slicer: 'orca', updatedAt: EPOCH, deleted: false },
]

// Taxas de referência: o Pedro deve conferir em Config, porque os marketplaces mudam as regras.
export const SEED_CHANNELS: SalesChannel[] = [
  { id: 'seed-channel-direct', name: 'Venda direta', commissionPct: 0, fixedFeeCents: 0, updatedAt: EPOCH, deleted: false },
  { id: 'seed-channel-ml', name: 'Mercado Livre (Clássico)', commissionPct: 14, fixedFeeCents: 675, updatedAt: EPOCH, deleted: false },
  { id: 'seed-channel-shopee', name: 'Shopee', commissionPct: 20, fixedFeeCents: 400, updatedAt: EPOCH, deleted: false },
]

export const SEED_FILAMENTS: Filament[] = [
  { id: 'seed-filament-pla', brand: 'Genérico', type: 'PLA', colorName: 'Preto', colorHex: '#000000', pricePaidCents: 10000, spoolWeightG: 1000, archived: false, updatedAt: EPOCH, deleted: false },
]

export const SEED_LOCATIONS: Location[] = [
  { id: 'seed-location-casa-a', name: 'Casa A', order: 0, archived: false, updatedAt: EPOCH, deleted: false },
  { id: 'seed-location-casa-b', name: 'Casa B', order: 1, archived: false, updatedAt: EPOCH, deleted: false },
  { id: 'seed-location-transito', name: 'Em trânsito', order: 2, archived: false, updatedAt: EPOCH, deleted: false },
]

export const SEED_SETTINGS: CostSettings = {
  id: SETTINGS_ID, energyCentsPerKwh: 90, laborCentsPerHour: 2500, failureRatePct: 10, marginPct: 60,
  packagingCents: 200, quoteValidityDays: 7, lowStockG: 150, headerName: 'PrintHub 3D', headerContact: '',
  ntfyServer: 'https://ntfy.sh', ntfyTopic: '',
  updatedAt: EPOCH, deleted: false,
}

async function seedTable<T extends Syncable>(table: Table<Stored<T>, string>, items: T[]) {
  for (const item of items) {
    if (!(await table.get(item.id))) await table.put({ ...item, dirty: 0 } as Stored<T>)
  }
}

export async function ensureSeeds(db: PrintHubDB): Promise<void> {
  await db.transaction('rw', [db.printers, db.channels, db.filaments, db.settings, db.locations], async () => {
    await seedTable(db.printers, SEED_PRINTERS)
    await seedTable(db.channels, SEED_CHANNELS)
    await seedTable(db.filaments, SEED_FILAMENTS)
    await seedTable(db.settings, [SEED_SETTINGS])
    await seedTable(db.locations, SEED_LOCATIONS)
  })
}
