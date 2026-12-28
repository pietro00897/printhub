import { newId } from '../domain/ids'
import type { SalesChannel } from '../domain/types'

/** Shopee 2026, segundo vendedores (as taxas mudam): até 79,99 = 20% + 4,50 por item; até 99,99 = 14% + 16; até 199,99 = 14% + 20; acima = 14% + 26. */
export const SHOPEE_2026: Pick<SalesChannel, 'commissionPct' | 'fixedFeeCents' | 'feePer' | 'tiers'> = {
  commissionPct: 14,
  fixedFeeCents: 2600,
  feePer: 'unit',
  tiers: [
    { upToCents: 7999, commissionPct: 20, fixedFeeCents: 450 },
    { upToCents: 9999, commissionPct: 14, fixedFeeCents: 1600 },
    { upToCents: 19999, commissionPct: 14, fixedFeeCents: 2000 },
  ],
}

/** Canal novo: taxa fixa por unidade vendida, como cobram os marketplaces. */
export function newChannel(): SalesChannel {
  return { id: newId(), name: 'Novo canal', commissionPct: 0, fixedFeeCents: 0, feePer: 'unit', updatedAt: '', deleted: false }
}
