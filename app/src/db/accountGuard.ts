import type { PrintHubDB } from './db'
import { ensureSeeds } from './seeds'

/** Conta dona dos dados guardados neste aparelho (tabela meta). */
export const DB_OWNER_KEY = 'dbOwner'

/** Apaga tudo o que está guardado neste aparelho e volta aos dados de exemplo. */
export async function wipeLocalData(db: PrintHubDB): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) await t.clear()
  })
  await ensureSeeds(db)
}

/**
 * Garante que o banco local é da conta que entrou. Se outra conta usou o app neste aparelho,
 * os dados dela somem antes de sincronizar: assim ninguém vê nem sobe para a própria conta
 * o que era de outra pessoa. Instalações antigas (sem dono gravado) ficam com quem entrar.
 */
export async function claimLocalData(db: PrintHubDB, userId: string): Promise<'same' | 'claimed' | 'wiped'> {
  const owner = (await db.meta.get(DB_OWNER_KEY))?.value
  if (owner === userId) return 'same'
  const wiped = owner !== undefined
  if (wiped) await wipeLocalData(db)
  await db.meta.put({ key: DB_OWNER_KEY, value: userId })
  return wiped ? 'wiped' : 'claimed'
}
