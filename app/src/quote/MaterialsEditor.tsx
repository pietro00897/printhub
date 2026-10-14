import type { Filament, QuoteMaterial } from '../domain/types'
import { Field, NumberInput, inputCls, secondaryButtonCls } from '../ui/fields'
import { formatG } from '../stock/format'
import { useStock } from '../stock/useStock'
import { filamentLabel } from './form'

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

  const stockNote = (m: QuoteMaterial) => {
    const total = stock?.byFilament.get(m.filamentId)
    if (total === undefined) return null // nenhum rolo cadastrado do filamento: não polui quem não usa o estoque
    const short = m.grams * quantity > total
    return (
      <p className="text-xs text-zinc-500">
        em estoque: {formatG(total)}
        {short && <span role="alert" className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">estoque insuficiente</span>}
      </p>
    )
  }

  return (
    <div className={`space-y-2 ${props.highlight ? 'rounded-lg p-1 ring-2 ring-amber-400' : ''}`}>
      {props.materials.map((m, i) => (
        <div key={i} className="space-y-1">
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Field label={`Filamento ${i + 1}`}>
                <select className={inputCls} value={m.filamentId} onChange={(e) => set(i, { filamentId: e.target.value })}>
                  {props.filaments
                    .filter((f) => !f.archived || f.id === m.filamentId)
                    .map((f) => (
                      <option key={f.id} value={f.id}>{filamentLabel(f)}{f.archived ? ' (arquivado)' : ''}</option>
                    ))}
                </select>
              </Field>
            </div>
            <div className="w-28">
              <NumberInput label={`Gramas ${i + 1}`} value={m.grams} onChange={(grams) => set(i, { grams })} />
            </div>
            {props.materials.length > 1 && (
              <button
                type="button"
                aria-label={`Remover filamento ${i + 1}`}
                className={secondaryButtonCls}
                onClick={() => props.onChange(props.materials.filter((_, j) => j !== i))}
              >
                ×
              </button>
            )}
          </div>
          {stockNote(m)}
        </div>
      ))}
      <button
        type="button"
        className={secondaryButtonCls}
        onClick={() => props.onChange([...props.materials, { filamentId: active[0]?.id ?? '', grams: 0 }])}
      >
        + cor
      </button>
    </div>
  )
}
