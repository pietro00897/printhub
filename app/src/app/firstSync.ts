import type { PrintHubDB } from '../db/db'

/**
 * Marca (tabela meta) de que este aparelho já completou uma sincronização com a nuvem nesta conta.
 * A tabela meta some quando outra conta entra (wipeLocalData), então a marca é sempre da conta atual.
 * Serve para não oferecer a configuração inicial antes de saber o que a conta já tem na nuvem:
 * gravar as configurações de exemplo antes disso sobrescreveria as de verdade.
 */
export const FIRST_SYNC_KEY = 'firstSyncAt'

export async function markFirstSync(db: PrintHubDB, now = new Date().toISOString()): Promise<void> {
  if (!(await db.meta.get(FIRST_SYNC_KEY))) await db.meta.put({ key: FIRST_SYNC_KEY, value: now })
}
