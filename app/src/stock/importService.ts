import { db as defaultDb, type PrintHubDB } from '../db/db'
import { repos } from '../db/repo'
import type { Filament } from '../domain/types'
import { doubtBlocksLaunch, filamentKey, priceConflicts, rowErrors, type PreviewRow } from './importPreview'
import { nextSpoolCode } from './stock'
import { blankEvent } from './stockService'

const DEFAULT_TARE_G = 200

export interface StockImportResult {
  spoolsCreated: number
  firstCode: string | null
  lastCode: string | null
  filamentsCreated: number
  pricesUpdated: number
}

export function newBatchId(): string {
  return crypto.randomUUID()
}

/**
 * Lança a prévia: filamentos novos, preços atualizados e carretéis (com evento create), tudo numa transação só.
 * Ids determinísticos por lote (os ids do Supabase são texto): repetir o mesmo batchId não duplica nada.
 * `filaments` (opcional) só antecipa a recusa de uma linha que aponta para filamento inexistente.
 */
export async function launchStockImport(
  batchId: string,
  rows: PreviewRow[],
  filaments?: Filament[],
  now: Date = new Date(),
  db: PrintHubDB = defaultDb,
): Promise<StockImportResult> {
  const result: StockImportResult = { spoolsCreated: 0, firstCode: null, lastCode: null, filamentsCreated: 0, pricesUpdated: 0 }
  const bad = rows.filter((r) => rowErrors(r).length)
  if (bad.length) throw new Error(`Há ${bad.length} linha(s) com erro. Corrija antes de lançar.`)
  const doubtful = rows.filter(doubtBlocksLaunch)
  if (doubtful.length) throw new Error(`Há ${doubtful.length} linha(s) com dúvida. Confira antes de lançar.`)
  if (new Set(rows.map((r) => r.key)).size !== rows.length) throw new Error('Linhas com a mesma chave.')
  if (filaments) {
    const known = new Set(filaments.map((f) => f.id))
    if (rows.some((r) => r.choice === 'existing' && !known.has(r.filamentId ?? ''))) throw new Error('Filamento escolhido não existe mais.')
  }
  if (!rows.length) return result

  const r = repos(db)
  await db.transaction('rw', db.filaments, db.spools, db.spoolEvents, async () => {
    const existing = await r.filaments.list()
    const spools = await r.spools.list()
    const codes = spools.map((s) => s.code)
    const lastTareOf = (filamentId: string) =>
      spools.filter((s) => s.filamentId === filamentId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.tareG ?? DEFAULT_TARE_G

    const newByKey = new Map<string, string>() // chave normalizada -> id do filamento do lote
    const priceTouched = new Set<string>()
    const spoolsDone: string[] = []
    // Um preço por filamento (o maior R$/kg do grupo), nunca "a última linha vence".
    const index = priceConflicts(rows, existing)
    const priceDone = new Set<string>()

    for (const row of rows) {
      let filamentId: string
      if (row.choice === 'existing') {
        const f = existing.find((x) => x.id === row.filamentId)
        if (!f) throw new Error('Filamento escolhido não existe mais.')
        filamentId = f.id
        const group = index.byRow.get(row.key)
        if (group && !priceDone.has(f.id)) {
          priceDone.add(f.id)
          const cur = (await r.filaments.get(f.id))?.pricePaidCents
          if (cur !== group.effectiveCents) {
            await r.filaments.update(f.id, (x) => ({ ...x, pricePaidCents: group.effectiveCents }))
            priceTouched.add(f.id)
          }
        }
      } else {
        const key = filamentKey(row)
        const known = newByKey.get(key)
        if (known) filamentId = known
        else {
          filamentId = `import:${batchId}:filament:${key}`
          if (!(await db.filaments.get(filamentId))) {
            const n = row.newFilament
            const group = index.byRow.get(row.key)
            await r.filaments.save({
              id: filamentId, updatedAt: '', deleted: false, brand: n.brand.trim(), type: n.type.trim(), colorName: n.colorName.trim(),
              colorHex: n.colorHex, pricePaidCents: group?.effectiveCents ?? row.priceCents ?? 0, spoolWeightG: group?.spoolWeightG ?? row.netG, archived: false,
            })
            result.filamentsCreated++
          }
          newByKey.set(key, filamentId)
        }
      }

      const tare = lastTareOf(filamentId)
      for (let n = 1; n <= row.quantity; n++) {
        const id = `import:${batchId}:${row.key}:${n}`
        if (await db.spools.get(id)) continue
        const code = nextSpoolCode(codes)
        codes.push(code)
        await r.spools.save({
          id, updatedAt: '', deleted: false, filamentId, locationId: row.locationId, code, initialNetG: row.netG, tareG: tare,
          status: 'active', tagUid: null, notes: '', createdAt: now.toISOString(),
          // preço desta compra fica no rolo (o do filamento continua sendo o de referência para orçar)
          ...(row.priceCents !== null && row.priceCents > 0 ? { pricePaidCents: row.priceCents } : {}),
        })
        await r.spoolEvents.save(blankEvent(id, 'create', now, { id: `${id}:create`, netG: row.netG, toLocationId: row.locationId }))
        spoolsDone.push(code)
      }
    }
    result.spoolsCreated = spoolsDone.length
    result.firstCode = spoolsDone[0] ?? null
    result.lastCode = spoolsDone[spoolsDone.length - 1] ?? null
    result.pricesUpdated = priceTouched.size
  })
  return result
}
