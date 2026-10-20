import { KINDS, type PrintHubDB } from '../db/db'

/** Há algum registro salvo no aparelho que ainda não subiu? */
export async function hasDirty(db: PrintHubDB): Promise<boolean> {
  for (const kind of KINDS) {
    if (await db.table(kind).where('dirty').equals(1).count()) return true
  }
  return false
}
