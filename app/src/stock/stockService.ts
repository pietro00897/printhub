import { db as defaultDb, type PrintHubDB } from '../db/db'
import { repos } from '../db/repo'
import { newId } from '../domain/ids'
import type { Spool, SpoolEvent, SpoolEventKind, SpoolStatus } from '../domain/types'
import { netFromGross, nextSpoolCode, type Allocation } from './stock'

export interface NewSpoolInput {
  filamentId: string
  locationId: string
  initialNetG: number
  tareG: number
  notes?: string
  quantity?: number
}

function blankEvent(spoolId: string, kind: SpoolEventKind, now: Date, extra: Partial<SpoolEvent>): SpoolEvent {
  return {
    id: newId(), updatedAt: '', deleted: false, spoolId, kind, at: now.toISOString(),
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
  return r.spoolEvents.save(blankEvent(spoolId, 'weigh', opts.now ?? new Date(), { netG: netFromGross(grossG, tare), note: opts.note ?? '' }))
}

export async function consumeSpool(
  spoolId: string,
  grams: number,
  opts: { note?: string; projectId?: string; partId?: string; now?: Date } = {},
  db: PrintHubDB = defaultDb,
): Promise<SpoolEvent> {
  return repos(db).spoolEvents.save(
    blankEvent(spoolId, 'consume', opts.now ?? new Date(), {
      deltaG: grams, note: opts.note ?? '', projectId: opts.projectId ?? null, partId: opts.partId ?? null,
    }),
  )
}

export async function adjustSpool(spoolId: string, netG: number, note = '', now: Date = new Date(), db: PrintHubDB = defaultDb): Promise<SpoolEvent> {
  return repos(db).spoolEvents.save(blankEvent(spoolId, 'adjust', now, { netG, note }))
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

export async function deductForPart(
  projectId: string,
  partId: string,
  allocations: Allocation[],
  now: Date = new Date(),
  db: PrintHubDB = defaultDb,
): Promise<SpoolEvent[]> {
  const out: SpoolEvent[] = []
  for (const a of allocations) {
    if (!a.spoolId || !(a.grams > 0)) continue
    out.push(await consumeSpool(a.spoolId, a.grams, { projectId, partId, now }, db))
  }
  return out
}

export async function revertPart(projectId: string, partId: string, db: PrintHubDB = defaultDb): Promise<number> {
  const events = await partDeductions(projectId, partId, db)
  for (const e of events) await repos(db).spoolEvents.remove(e.id)
  return events.length
}
