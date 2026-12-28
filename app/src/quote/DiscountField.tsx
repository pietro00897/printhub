import type { QuoteDiscount } from '../domain/types'
import { MoneyInput, NumberInput } from '../ui/fields'

const toggleCls =
  'min-h-[42px] min-w-11 border border-zinc-300 px-3 text-[15px] font-semibold transition-colors duration-150 first:rounded-l-lg last:rounded-r-lg last:-ml-px aria-pressed:border-orange-600 aria-pressed:bg-orange-600/10 aria-pressed:text-orange-800 disabled:opacity-40 dark:border-zinc-700 dark:aria-pressed:border-orange-300 dark:aria-pressed:bg-orange-300/10 dark:aria-pressed:text-orange-200'

/** Desconto do orçamento, em % ou em R$. Zero = sem desconto. */
export function DiscountField({ value, onChange }: { value: QuoteDiscount | null; onChange: (d: QuoteDiscount | null) => void }) {
  const kind = value?.kind ?? 'pct'
  const amount = value?.value ?? 0
  // Zero continua guardando o tipo escolhido (R$ não volta para %); o cálculo e o registro ignoram desconto zero.
  const set = (v: number) => onChange({ kind, value: v })
  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        {kind === 'pct' ? (
          <NumberInput label="Desconto (%)" min={0} max={100} value={amount} onChange={set} />
        ) : (
          <MoneyInput label="Desconto (R$)" min={0} cents={amount} onChange={set} />
        )}
      </div>
      <div role="group" aria-label="Desconto em" className="mt-[23px] flex shrink-0">
        <button type="button" className={toggleCls} aria-pressed={kind === 'pct'} aria-label="Desconto em porcentagem" onClick={() => kind !== 'pct' && onChange({ kind: 'pct', value: 0 })}>
          %
        </button>
        <button type="button" className={toggleCls} aria-pressed={kind === 'cents'} aria-label="Desconto em reais" onClick={() => kind !== 'cents' && onChange({ kind: 'cents', value: 0 })}>
          R$
        </button>
      </div>
    </div>
  )
}
