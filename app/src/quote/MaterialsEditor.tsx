import type { Filament, QuoteMaterial } from '../domain/types'
import { Field, NumberInput, inputCls, secondaryButtonCls } from '../ui/fields'
import { filamentLabel } from './form'

export function MaterialsEditor(props: {
  materials: QuoteMaterial[]
  filaments: Filament[]
  highlight?: boolean
  onChange: (materials: QuoteMaterial[]) => void
}) {
  const active = props.filaments.filter((f) => !f.archived)
  const set = (index: number, patch: Partial<QuoteMaterial>) =>
    props.onChange(props.materials.map((m, i) => (i === index ? { ...m, ...patch } : m)))

  return (
    <div className={`space-y-2 ${props.highlight ? 'rounded-lg p-1 ring-2 ring-amber-400' : ''}`}>
      {props.materials.map((m, i) => (
        <div key={i} className="flex items-end gap-2">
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
