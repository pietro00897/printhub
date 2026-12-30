import { useLayoutEffect, useRef } from 'react'
import type { Filament, QuoteMaterial } from '../domain/types'
import { Field, NumberInput, inputCls } from '../ui/fields'
import { highlightCls } from '../ui/highlight'
import { CloseIcon, PlusIcon } from '../ui/icons'
import { formatG } from '../stock/format'
import { useStock } from '../stock/useStock'
import { filamentLabel } from './form'
import { canAnimate, EASE_OUT, prefersReducedMotion } from './motion'

export function MaterialsEditor(props: {
  materials: QuoteMaterial[]
  filaments: Filament[]
  highlight?: boolean
  quantity?: number
  onChange: (materials: QuoteMaterial[]) => void
}) {
  const stock = useStock()
  const quantity = props.quantity ?? 1
  const active = props.filaments.filter((f) => !f.archived)
  const set = (index: number, patch: Partial<QuoteMaterial>) =>
    props.onChange(props.materials.map((m, i) => (i === index ? { ...m, ...patch } : m)))

  // A linha nova entra com uma animação curta (sem movimento quando o sistema pede menos).
  const listRef = useRef<HTMLDivElement>(null)
  const count = useRef(props.materials.length)
  useLayoutEffect(() => {
    const grew = props.materials.length > count.current
    count.current = props.materials.length
    if (!grew || !canAnimate() || prefersReducedMotion()) return
    const row = listRef.current?.lastElementChild
    row?.animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: EASE_OUT })
  }, [props.materials.length])

  const stockNote = (m: QuoteMaterial) => {
    if (!stock) return null // ainda carregando
    const total = stock.byFilament.get(m.filamentId)
    if (total === undefined) return <p className="mt-1 text-[12.5px] text-zinc-500">Sem rolo no estoque</p>
    const short = m.grams * quantity > total
    return (
      <p className={`mt-1 text-[12.5px] ${short ? 'text-danger' : 'text-zinc-500'}`}>
        {formatG(total)} no estoque
        {short && <span role="alert">, não dá para esta peça</span>}
      </p>
    )
  }

  return (
    <div className={props.highlight === undefined ? '' : highlightCls(props.highlight)}>
      <div ref={listRef} className="space-y-2.5">
        {props.materials.map((m, i) => {
          const filament = props.filaments.find((f) => f.id === m.filamentId)
          return (
            <div key={i}>
              <div className="grid grid-cols-[minmax(0,1fr)_7rem_2.25rem] max-md:grid-cols-[minmax(0,1fr)_2.75rem] items-end gap-2.5">
                <div className="max-md:col-span-2">
                  <Field label={`Filamento ${i + 1}`}>
                    <span className="relative block">
                      <i
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/.25)] transition-colors duration-200"
                        style={{ backgroundColor: filament?.colorHex ?? 'transparent' }}
                      />
                      <select className={`${inputCls} pl-[38px]`} value={m.filamentId} onChange={(e) => set(i, { filamentId: e.target.value })}>
                        {!props.filaments.some((f) => f.id === m.filamentId) && <option value={m.filamentId} disabled>{m.filamentId ? 'Filamento removido: escolha outro' : 'Escolha o filamento'}</option>}
                        {props.filaments
                          .filter((f) => !f.archived || f.id === m.filamentId)
                          .map((f) => (
                            <option key={f.id} value={f.id}>{filamentLabel(f)}{f.archived ? ' (arquivado)' : ''}</option>
                          ))}
                      </select>
                    </span>
                  </Field>
                </div>
                <NumberInput label={`Gramas ${i + 1}`} min={0} value={m.grams} onChange={(grams) => set(i, { grams })} />
                {props.materials.length > 1 ? (
                  <button
                    type="button"
                    aria-label={`Remover filamento ${i + 1}`}
                    className="grid h-[42px] w-9 max-md:size-11 place-items-center rounded-lg border border-zinc-300 text-zinc-500 transition-colors hover:border-zinc-400 hover:text-zinc-900 dark:border-zinc-700 dark:hover:border-zinc-600 dark:hover:text-zinc-100"
                    onClick={() => props.onChange(props.materials.filter((_, j) => j !== i))}
                  >
                    <CloseIcon size={16} stroke={2} />
                  </button>
                ) : (
                  <span />
                )}
              </div>
              {stockNote(m)}
            </div>
          )
        })}
      </div>
      <button
        type="button"
        className="mt-2.5 inline-flex items-center gap-1.5 rounded py-1.5 font-semibold text-orange-700 hover:underline dark:text-orange-300"
        onClick={() => props.onChange([...props.materials, { filamentId: active[0]?.id ?? '', grams: 0 }])}
      >
        <PlusIcon size={16} stroke={2} />
        Adicionar cor
      </button>
    </div>
  )
}
