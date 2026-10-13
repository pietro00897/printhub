import { formatBRL } from '../domain/money'
import type { CalcBreakdown } from '../domain/types'
import { MoneyInput } from '../ui/fields'

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-zinc-500">{label}</div>
      <div className="text-xl font-semibold" data-testid={`stat-${label}`}>{value}</div>
    </div>
  )
}

export function ResultPanel(props: {
  breakdown: CalcBreakdown
  frozen: boolean
  overridden: boolean
  onFinalPrice: (cents: number) => void
  onResetFinal: () => void
}) {
  const b = props.breakdown
  return (
    <section aria-label="Resultado" className="grid grid-cols-2 gap-3 rounded-xl bg-white p-4 shadow-sm dark:bg-zinc-900">
      <Stat label="Custo" value={formatBRL(b.totalCostCents)} />
      <Stat label="Preço sugerido" value={formatBRL(b.suggestedPriceCents)} />
      <div className="col-span-2">
        {props.frozen ? (
          <Stat label="Preço final" value={formatBRL(b.finalPriceCents)} />
        ) : (
          <MoneyInput label="Preço final" cents={b.finalPriceCents} onChange={props.onFinalPrice} />
        )}
        {props.overridden && !props.frozen && (
          <button type="button" className="mt-1 text-sm text-orange-600" onClick={props.onResetFinal}>
            Usar preço sugerido
          </button>
        )}
      </div>
      <Stat label="Lucro" value={`${formatBRL(b.profitCents)} (${b.effectiveMarginPct.toFixed(0)}%)`} />
    </section>
  )
}
