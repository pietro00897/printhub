import type { Table } from 'dexie'
import type { CostSettings, Filament, Location, PrinterProfile, SalesChannel, Syncable } from '../domain/types'
import type { PrintHubDB, Stored } from './db'

// Data antiga: qualquer edição real (local ou vinda da nuvem) sempre vence o seed.
export const SEED_EPOCH = '1970-01-01T00:00:00.000Z'
const EPOCH = SEED_EPOCH
export const SETTINGS_ID = 'singleton'

// Uma impressora de exemplo para o orçamento funcionar logo na primeira abertura. Cada pessoa edita,
// apaga ou cadastra as suas em Config. Só entra quando o aparelho ainda não tem nenhuma impressora.
export const SEED_PRINTERS: PrinterProfile[] = [
  { id: 'seed-printer-exemplo', name: 'Bambu Lab A1 Mini (exemplo)', powerW: 80, purchaseCents: 180000, lifeHours: 5000, maintenanceCentsPerHour: 30, slicer: 'orca', updatedAt: EPOCH, deleted: false },
]

// Taxas de referência: confira em Config, porque os marketplaces mudam as regras.
export const SEED_CHANNELS: SalesChannel[] = [
  { id: 'seed-channel-direct', name: 'Venda direta', commissionPct: 0, fixedFeeCents: 0, updatedAt: EPOCH, deleted: false },
  { id: 'seed-channel-ml', name: 'Mercado Livre (Clássico)', commissionPct: 14, fixedFeeCents: 675, updatedAt: EPOCH, deleted: false },
  // Shopee 2026, segundo vendedores (as taxas mudam): faixas por preço da unidade, taxa fixa por item vendido
  {
    id: 'seed-channel-shopee', name: 'Shopee', commissionPct: 14, fixedFeeCents: 2600, feePer: 'unit',
    tiers: [
      { upToCents: 7999, commissionPct: 20, fixedFeeCents: 450 },
      { upToCents: 9999, commissionPct: 14, fixedFeeCents: 1600 },
      { upToCents: 19999, commissionPct: 14, fixedFeeCents: 2000 },
    ],
    updatedAt: EPOCH, deleted: false,
  },
]

export const SEED_FILAMENTS: Filament[] = [
  { id: 'seed-filament-pla', brand: 'Genérico', type: 'PLA', colorName: 'Preto', colorHex: '#000000', pricePaidCents: 10000, spoolWeightG: 1000, archived: false, updatedAt: EPOCH, deleted: false },
]

// Um local genérico para o estoque. Só entra quando o aparelho ainda não tem nenhum local.
export const SEED_LOCATIONS: Location[] = [
  { id: 'seed-location-principal', name: 'Principal', order: 0, archived: false, updatedAt: EPOCH, deleted: false },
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

// Impressoras e locais são de cada pessoa: o exemplo só entra numa tabela vazia, para não aparecer
// no meio dos cadastros de quem já usa o app.
async function seedIfEmpty<T extends Syncable>(table: Table<Stored<T>, string>, items: T[]) {
  if ((await table.count()) === 0) await seedTable(table, items)
}

export async function ensureSeeds(db: PrintHubDB): Promise<void> {
  await db.transaction('rw', [db.printers, db.channels, db.filaments, db.settings, db.locations], async () => {
    await seedIfEmpty(db.printers, SEED_PRINTERS)
    await seedTable(db.channels, SEED_CHANNELS)
    await seedTable(db.filaments, SEED_FILAMENTS)
    await seedTable(db.settings, [SEED_SETTINGS])
    await seedIfEmpty(db.locations, SEED_LOCATIONS)
  })
}
