import { useState } from 'react'
import { repo } from '../db/repo'
import { SETTINGS_ID } from '../db/seeds'
import type { CostSettings } from '../domain/types'
import { CLEANUP_DAY_OPTIONS } from '../quotes/cleanup'
import { Field, inputCls } from '../ui/fields'
import { SectionTitle } from '../ui/layout'

const label = (days: number) => (days === 0 ? 'Nunca' : days === 365 ? 'Depois de 1 ano parado' : `Depois de ${days} dias parado`)

/** Limpeza automática dos orçamentos antigos (issue #88). Salva na hora, como o estilo do PDF. */
export function QuoteCleanupSection({ initial }: { initial: CostSettings }) {
  const [days, setDays] = useState(initial.quoteCleanupDays ?? 0)
  const [saved, setSaved] = useState(false)
  return (
    <section className="space-y-4">
      <SectionTitle>Orçamentos antigos</SectionTitle>
      <div className="grid gap-x-4 gap-y-3 md:grid-cols-2">
        <Field label="Apagar sozinho">
          <select
            className={inputCls}
            value={days}
            onChange={async (e) => {
              const quoteCleanupDays = Number(e.target.value)
              setDays(quoteCleanupDays)
              setSaved(false)
              const cur = await repo.settings.get(SETTINGS_ID)
              if (!cur) return
              await repo.settings.save({ ...cur, quoteCleanupDays })
              setSaved(true)
            }}
          >
            {CLEANUP_DAY_OPTIONS.map((d) => <option key={d} value={d}>{label(d)}</option>)}
          </select>
        </Field>
        <p className="m-0 self-end text-[12.5px] text-zinc-500 md:col-span-2">
          Nunca apaga orçamento aprovado nem ligado a um projeto ou a um cliente cadastrado. "Parado" é sem nenhuma mudança nesse tempo.
          Para apagar um agora, use Excluir na lista de Orçamentos.
        </p>
        <p role="status" className="m-0 text-sm text-green-800 dark:text-green-300">{saved ? 'Escolha salva.' : ''}</p>
      </div>
    </section>
  )
}
