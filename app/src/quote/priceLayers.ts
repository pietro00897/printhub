import type { CalcBreakdown } from '../domain/types'

export type LayerKey = 'filament' | 'energy' | 'wear' | 'labor' | 'failures' | 'extras' | 'fees' | 'profit'

export interface PriceLayer {
  key: LayerKey
  kind: 'cost' | 'profit'
  label: string
  cents: number
}

/**
 * Camadas do preço, de baixo para cima: custos por peça × quantidade, falhas (o resto do custo),
 * embalagem e frete, taxas do canal e lucro. Camadas zeradas somem, exceto o lucro.
 * Com prejuízo, a última camada tem `cents` negativo e não entra na soma do preço.
 *
 * `quantity` multiplica filamento, energia, desgaste e mão de obra. Em breakdowns de itens
 * (`QuoteItemsBreakdown`) esses valores já são totais do pedido: passe `quantity: 1`.
 * Em snapshots antigos (sem `items`) eles são por peça: passe a quantidade do item 1.
 */
export function priceLayers(b: CalcBreakdown, opts: { quantity: number; extrasCents: number }): PriceLayer[] {
  const qty = opts.quantity
  const filament = Math.round(b.filamentCents * qty)
  const energy = Math.round(b.energyCents * qty)
  const wear = Math.round(b.wearCents * qty)
  const labor = Math.round(b.laborCents * qty)
  const failures = Math.max(0, b.totalCostCents - opts.extrasCents - (filament + energy + wear + labor))
  const layers: PriceLayer[] = [
    { key: 'filament', kind: 'cost', label: 'Filamento', cents: filament },
    { key: 'energy', kind: 'cost', label: 'Energia', cents: energy },
    { key: 'wear', kind: 'cost', label: 'Desgaste', cents: wear },
    { key: 'labor', kind: 'cost', label: 'Mão de obra', cents: labor },
    { key: 'failures', kind: 'cost', label: 'Falhas', cents: failures },
    { key: 'extras', kind: 'cost', label: 'Embalagem e frete', cents: opts.extrasCents },
    { key: 'fees', kind: 'cost', label: 'Taxas do canal', cents: b.commissionCents },
  ].filter((l) => l.cents !== 0) as PriceLayer[]
  layers.push({ key: 'profit', kind: 'profit', label: b.profitCents < 0 ? 'Prejuízo' : 'Lucro', cents: b.profitCents })
  return layers
}
