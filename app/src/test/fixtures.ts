import type { Location, PrinterProfile } from '../domain/types'
import type { PrintHubDB } from '../db/db'
import { ensureSeeds } from '../db/seeds'

// Dados de teste: duas impressoras e três locais, para os testes cobrirem escolha de impressora,
// troca de local e o local "Em trânsito". Não é o que o app cria numa instalação nova (veja db/seeds.ts).
const EPOCH = '1970-01-01T00:00:00.000Z'

export const TEST_PRINTERS: PrinterProfile[] = [
  { id: 'seed-printer-ad5x', name: 'Flashforge AD5X', powerW: 120, purchaseCents: 300000, lifeHours: 5000, maintenanceCentsPerHour: 50, slicer: 'orca-flashforge', updatedAt: EPOCH, deleted: false },
  { id: 'seed-printer-n4pro', name: 'Elegoo Neptune 4 Pro', powerW: 150, purchaseCents: 200000, lifeHours: 5000, maintenanceCentsPerHour: 50, slicer: 'orca', updatedAt: EPOCH, deleted: false },
]

export const TEST_LOCATIONS: Location[] = [
  { id: 'seed-location-casa-a', name: 'Casa A', order: 0, archived: false, updatedAt: EPOCH, deleted: false },
  { id: 'seed-location-casa-b', name: 'Casa B', order: 1, archived: false, updatedAt: EPOCH, deleted: false },
  { id: 'seed-location-transito', name: 'Em trânsito', order: 2, archived: false, updatedAt: EPOCH, deleted: false },
]

/** Grava as impressoras e locais de teste e depois os dados iniciais do app (canais, filamento, configurações). */
export async function seedTestData(db: PrintHubDB): Promise<void> {
  await db.transaction('rw', [db.printers, db.locations], async () => {
    for (const p of TEST_PRINTERS) if (!(await db.printers.get(p.id))) await db.printers.put({ ...p, dirty: 0 })
    for (const l of TEST_LOCATIONS) if (!(await db.locations.get(l.id))) await db.locations.put({ ...l, dirty: 0 })
  })
  await ensureSeeds(db)
}
