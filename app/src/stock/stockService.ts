import { db as defaultDb, type PrintHubDB } from '../db/db'
import { repos } from '../db/repo'
import { newId, nowIso } from '../domain/ids'
import { withWaste } from '../project/record'
import type { PartWaste, Spool, SpoolEvent, SpoolEventKind, SpoolStatus } from '../domain/types'
import { queueLowStockCheck } from './lowStockAlert'
import { netFromGross, nextSpoolCode, type Allocation } from './stock'

export interface NewSpoolInput {
  filamentId: string
  locationId: string
  initialNetG: number
  tareG: number
  notes?: string
  quantity?: number
  /** Preço pago por rolo (centavos); ausente = o rolo usa o preço do filamento. */
  pricePaidCents?: number
}

export function blankEvent(spoolId: string, kind: SpoolEventKind, now: Date, extra: Partial<SpoolEvent>): SpoolEvent {
  // `at` nunca passa do relógio de quem grava (um `at` no futuro dominaria a ordenação dos outros aparelhos)
  const at = new Date(Math.min(now.getTime(), Date.now()))
  return {
    id: newId(), updatedAt: '', deleted: false, spoolId, kind, at: at.toISOString(),
    netG: null, deltaG: null, fromLocationId: null, toLocationId: null, projectId: null, partId: null, note: '',
    ...extra,
  }
}

export async function createSpools(input: NewSpoolInput, now: Date = new Date(), db: PrintHubDB = defaultDb): Promise<Spool[]> {
  const r = repos(db)
  const quantity = Math.max(1, Math.floor(input.quantity ?? 1))
  const codes = (await r.spools.list()).map((s) => s.code)
  const created: Spool[] = []
  for (let i = 0; i < quantity; i++) {
    const code = nextSpoolCode(codes)
    codes.push(code)
    const spool = await r.spools.save({
      id: newId(), updatedAt: '', deleted: false, filamentId: input.filamentId, locationId: input.locationId, code,
      initialNetG: input.initialNetG, tareG: input.tareG, status: 'active', tagUid: null, notes: input.notes ?? '',
      createdAt: now.toISOString(),
      ...(input.pricePaidCents !== undefined && input.pricePaidCents > 0 ? { pricePaidCents: Math.round(input.pricePaidCents) } : {}),
    })
    await r.spoolEvents.save(blankEvent(spool.id, 'create', now, { netG: input.initialNetG, toLocationId: input.locationId }))
    created.push(spool)
  }
  return created
}

export async function weighSpool(
  spoolId: string,
  grossG: number,
  opts: { tareG?: number; note?: string; now?: Date } = {},
  db: PrintHubDB = defaultDb,
): Promise<SpoolEvent> {
  const r = repos(db)
  const spool = await r.spools.get(spoolId)
  if (!spool) throw new Error('Rolo não encontrado')
  let tare = spool.tareG
  if (opts.tareG !== undefined && opts.tareG !== spool.tareG) {
    tare = opts.tareG
    await r.spools.update(spoolId, (s) => ({ ...s, tareG: tare }))
  }
  const saved = await r.spoolEvents.save(blankEvent(spoolId, 'weigh', opts.now ?? new Date(), { netG: netFromGross(grossG, tare), note: opts.note ?? '' }))
  queueLowStockCheck([spoolId], db)
  return saved
}

export async function consumeSpool(
  spoolId: string,
  grams: number,
  opts: { note?: string; projectId?: string; partId?: string; now?: Date; id?: string } = {},
  db: PrintHubDB = defaultDb,
): Promise<SpoolEvent> {
  const saved = await repos(db).spoolEvents.save(
    blankEvent(spoolId, 'consume', opts.now ?? new Date(), {
      ...(opts.id ? { id: opts.id } : {}),
      deltaG: grams, note: opts.note ?? '', projectId: opts.projectId ?? null, partId: opts.partId ?? null,
    }),
  )
  queueLowStockCheck([spoolId], db)
  return saved
}

export async function adjustSpool(spoolId: string, netG: number, note = '', now: Date = new Date(), db: PrintHubDB = defaultDb): Promise<SpoolEvent> {
  const saved = await repos(db).spoolEvents.save(blankEvent(spoolId, 'adjust', now, { netG, note }))
  queueLowStockCheck([spoolId], db)
  return saved
}

// Sem evento se o rolo já está no destino (ou não existe).
export async function moveSpool(spoolId: string, toLocationId: string, now: Date = new Date(), db: PrintHubDB = defaultDb): Promise<SpoolEvent | null> {
  const r = repos(db)
  const spool = await r.spools.get(spoolId)
  if (!spool || spool.locationId === toLocationId) return null
  const from = spool.locationId
  await r.spools.update(spoolId, (s) => ({ ...s, locationId: toLocationId }))
  return r.spoolEvents.save(blankEvent(spoolId, 'move', now, { fromLocationId: from, toLocationId }))
}

export async function setSpoolStatus(spoolId: string, status: SpoolStatus, db: PrintHubDB = defaultDb): Promise<void> {
  await repos(db).spools.update(spoolId, (s) => (s.status === status ? s : { ...s, status }))
}

export async function partDeductions(projectId: string, partId: string, db: PrintHubDB = defaultDb): Promise<SpoolEvent[]> {
  return (await repos(db).spoolEvents.list()).filter((e) => e.kind === 'consume' && e.projectId === projectId && e.partId === partId)
}

/** FT10: a perda de uma cancelada entra no custo da peça. Não grava consumo com projeto/peça, então `partDeductions` não muda. */
export async function recordPartWaste(projectId: string, partId: string, waste: PartWaste, db: PrintHubDB = defaultDb): Promise<void> {
  await repos(db).projects.update(projectId, (cur) => ({ ...cur, parts: cur.parts.map((p) => (p.id === partId ? withWaste(p, waste) : p)) }))
}

export interface DeductForPartOptions {
  /** A peça ainda não está "impressa": vira "impressa" na mesma transação, e só se algum consumo for gravado. */
  markPrinted?: boolean
  /** Prefixo do id dos consumos (padrão `consume:<projeto>:<peça>`). Reimpressão usa `consume:history:<id do histórico>`. */
  idPrefix?: string
}

export async function deductForPart(
  projectId: string,
  partId: string,
  allocations: Allocation[],
  now: Date = new Date(),
  db: PrintHubDB = defaultDb,
  opts: DeductForPartOptions = {},
): Promise<SpoolEvent[]> {
  const r = repos(db)
  const done = await db.transaction('rw', db.projects, db.spoolEvents, async () => {
    // Estado atual do banco: a peça pode ter saído de "impressa" enquanto o diálogo estava aberto
    const part = (await r.projects.get(projectId))?.parts.find((p) => p.id === partId)
    if (!part || (part.status !== 'printed' && !opts.markPrinted)) return []
    const out: SpoolEvent[] = []
    for (const [i, a] of allocations.entries()) {
      if (!a.spoolId || !(a.grams > 0)) continue
      // id determinístico: dois aparelhos descontando a mesma peça colapsam no LWW; regravar desfaz o estorno
      const id = `${opts.idPrefix ?? `consume:${projectId}:${partId}`}:${a.index ?? i}`
      out.push(
        await r.spoolEvents.save(
          blankEvent(a.spoolId, 'consume', now, { id, deltaG: a.grams, projectId, partId }),
        ),
      )
    }
    if (opts.markPrinted && part.status !== 'printed' && out.length > 0) {
      await r.projects.update(projectId, (cur) => ({ ...cur, parts: cur.parts.map((p) => (p.id === partId ? { ...p, status: 'printed', printedCount: p.quantity } : p)) }))
    }
    return out
  })
  queueLowStockCheck(done.map((e) => e.spoolId), db)
  return done
}

export async function revertPart(projectId: string, partId: string, db: PrintHubDB = defaultDb): Promise<number> {
  const events = await partDeductions(projectId, partId, db)
  for (const e of events) await repos(db).spoolEvents.remove(e.id)
  return events.length
}

// Exclui o rolo e o histórico dele numa transação só
export async function deleteSpool(spoolId: string, db: PrintHubDB = defaultDb): Promise<void> {
  const r = repos(db)
  await db.transaction('rw', db.spools, db.spoolEvents, async () => {
    await r.spools.remove(spoolId)
    for (const e of (await r.spoolEvents.list()).filter((x) => x.spoolId === spoolId)) await r.spoolEvents.remove(e.id)
  })
}

// Muda o peso inicial. Sem pesagem/ajuste depois do cadastro, o evento create acompanha (o restante muda);
// com pesagem/ajuste, só o campo muda (afeta apenas o percentual).
export async function setInitialNetG(spoolId: string, netG: number, db: PrintHubDB = defaultDb): Promise<void> {
  const r = repos(db)
  await db.transaction('rw', db.spools, db.spoolEvents, async () => {
    const spool = await r.spools.update(spoolId, (s) => (s.initialNetG === netG ? s : { ...s, initialNetG: netG }))
    if (!spool) return
    const events = (await r.spoolEvents.list()).filter((e) => e.spoolId === spoolId)
    const create = events.find((e) => e.kind === 'create')
    if (!create) return
    const rebased = events.some((e) => (e.kind === 'weigh' || e.kind === 'adjust') && Date.parse(e.at) >= Date.parse(create.at))
    if (!rebased && create.netG !== netG) await r.spoolEvents.update(create.id, (e) => ({ ...e, netG }))
  })
}

// Troca a ordem de dois locais atomicamente (as duas linhas ou nenhuma)
export async function swapLocationOrder(aId: string, bId: string, db: PrintHubDB = defaultDb): Promise<void> {
  await db.transaction('rw', db.locations, async () => {
    const [a, b] = await Promise.all([db.locations.get(aId), db.locations.get(bId)])
    if (!a || !b || a.deleted || b.deleted) return
    const updatedAt = nowIso()
    await db.locations.bulkPut([
      { ...a, order: b.order, updatedAt, dirty: 1 },
      { ...b, order: a.order, updatedAt, dirty: 1 },
    ])
  })
}
