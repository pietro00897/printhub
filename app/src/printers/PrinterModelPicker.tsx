import { useId, useMemo, useState } from 'react'
import { inputCls } from '../ui/fields'
import { BRANDS, modelSummary, searchModels } from './printerModels'

export const OTHER_MODEL = 'outra'

/**
 * Escolha da impressora numa lista com busca, agrupada por marca. Feita para o celular: linhas altas,
 * busca que tolera "ender3" ou "a1 mini", e a opção "Outra" sempre visível no fim.
 * `sticky`: a busca fica presa no topo de quem rola (a janela do primeiro uso).
 * `maxHeight`: a lista rola sozinha (dentro de Config, para não empurrar a página).
 */
export function PrinterModelPicker({ value, onChange, allowOther = false, sticky = false, maxHeight = false, autoFocus = false }: {
  value: string
  onChange: (id: string) => void
  allowOther?: boolean
  sticky?: boolean
  maxHeight?: boolean
  autoFocus?: boolean
}) {
  const [query, setQuery] = useState('')
  const name = useId()
  const searchId = useId()
  const found = useMemo(() => searchModels(query), [query])
  const groups = BRANDS.map((b) => ({ brand: b, models: found.filter((m) => m.brand === b) })).filter((g) => g.models.length > 0)

  const row = (id: string, title: string, sub?: string, hiddenPrefix?: string) => (
    <label
      key={id}
      className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-transparent px-3 py-2 transition-colors duration-150 hover:bg-zinc-900/5 has-[:checked]:border-orange-600 has-[:checked]:bg-orange-50 has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-orange-300/50 dark:hover:bg-white/5 dark:has-[:checked]:border-orange-300 dark:has-[:checked]:bg-orange-300/10"
    >
      <input
        type="radio"
        name={name}
        value={id}
        className="peer sr-only"
        aria-label={[hiddenPrefix ? `${hiddenPrefix} ${title}` : title, sub].filter(Boolean).join(', ')}
        checked={value === id}
        onChange={() => onChange(id)}
      />
      <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-full border-2 border-zinc-400 peer-checked:border-orange-600 peer-checked:bg-orange-600 dark:peer-checked:border-orange-300 dark:peer-checked:bg-orange-300">
        <span className="size-1.5 rounded-full bg-white dark:bg-zinc-900" />
      </span>
      <span className="min-w-0">
        <span className="block text-[15px] font-medium">{title}</span>
        {sub && <span className="block text-[12.5px] text-zinc-500">{sub}</span>}
      </span>
    </label>
  )

  return (
    <div className="grid gap-2">
      <div className={sticky ? 'sticky -top-4 z-10 -mx-1 bg-white px-1 pt-1 pb-2 dark:bg-zinc-900' : ''}>
        <label htmlFor={searchId} className="mb-1 block text-[13px] font-medium">Buscar impressora</label>
        <input
          id={searchId}
          type="search"
          className={inputCls}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Ex.: A1 Mini, Ender 3, K1C"
          autoComplete="off"
          autoFocus={autoFocus}
        />
      </div>
      <fieldset className={`m-0 min-w-0 border-0 p-0 ${maxHeight ? 'max-h-[55vh] overflow-y-auto' : ''}`}>
        <legend className="sr-only">Modelo da impressora</legend>
        {groups.map((g) => (
          <div key={g.brand} role="group" aria-label={g.brand} className="mb-2">
            <p className="m-0 px-3 pt-2 pb-1 text-[12px] font-semibold tracking-wide text-zinc-500 uppercase">{g.brand}</p>
            {g.models.map((m) => {
              const short = m.name.startsWith(g.brand) ? m.name.slice(g.brand.length).trim() : ''
              return short ? row(m.id, short, modelSummary(m) || undefined, g.brand) : row(m.id, m.name, modelSummary(m) || undefined)
            })}
          </div>
        ))}
        {groups.length === 0 && (
          <p role="status" className="m-0 px-3 py-2 text-[14px] text-zinc-500">
            Nenhuma impressora com “{query.trim()}”.{allowOther ? ' Escolha Outra e digite os dados.' : ''}
          </p>
        )}
        {allowOther && <div className="mt-1 border-t border-zinc-200 pt-2 dark:border-zinc-700">{row(OTHER_MODEL, 'Outra / não está na lista', 'Você digita nome e potência')}</div>}
      </fieldset>
    </div>
  )
}
