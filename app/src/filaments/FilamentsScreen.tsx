import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { repo } from '../db/repo'
import { newId } from '../domain/ids'
import { formatBRL, pricePerKgCents } from '../domain/money'
import type { Filament } from '../domain/types'
import { filamentLabel } from '../quote/form'
import { Field, MoneyInput, NumberInput, TextInput, buttonCls, secondaryButtonCls } from '../ui/fields'

const blank = (): Filament => ({
  id: newId(), brand: '', type: 'PLA', colorName: '', colorHex: '#000000',
  pricePaidCents: 0, spoolWeightG: 1000, archived: false, updatedAt: '', deleted: false,
})

function FilamentForm({ value, onSave, onCancel }: { value: Filament; onSave: (f: Filament) => Promise<void>; onCancel: () => void }) {
  const [f, setF] = useState(value)
  return (
    <form
      aria-label="Filamento"
      className="grid gap-3 rounded-xl bg-white p-4 shadow-sm md:grid-cols-2 dark:bg-zinc-900"
      onSubmit={(e) => {
        e.preventDefault()
        void onSave(f)
      }}
    >
      <TextInput label="Marca" value={f.brand} onChange={(brand) => setF({ ...f, brand })} />
      <TextInput label="Tipo" value={f.type} onChange={(type) => setF({ ...f, type })} />
      <TextInput label="Cor" value={f.colorName} onChange={(colorName) => setF({ ...f, colorName })} />
      <Field label="Cor (amostra)">
        <input type="color" className="h-10 w-full" value={f.colorHex} onChange={(e) => setF({ ...f, colorHex: e.target.value })} />
      </Field>
      <MoneyInput label="Preço pago" cents={f.pricePaidCents} onChange={(pricePaidCents) => setF({ ...f, pricePaidCents })} />
      <NumberInput label="Peso do rolo (g)" value={f.spoolWeightG} onChange={(spoolWeightG) => setF({ ...f, spoolWeightG })} />
      <div className="flex gap-2 md:col-span-2">
        <button className={buttonCls} disabled={!f.brand.trim() || f.spoolWeightG <= 0} title="Informe a marca e um peso de rolo maior que zero">Salvar</button>
        <button type="button" className={secondaryButtonCls} onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  )
}

export function FilamentsScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const filaments = useLiveQuery(() => repo.filaments.list(), []) ?? []
  const [editing, setEditing] = useState<Filament | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)
  const archived = filaments.filter((f) => f.archived)

  return (
    <div className="space-y-3">
      <div className={`flex items-center ${embedded ? 'justify-end' : 'justify-between'}`}>
        {!embedded && <h1 className="text-xl font-bold">Filamentos</h1>}
        <button type="button" className={buttonCls} onClick={() => setEditing(blank())}>Novo filamento</button>
      </div>
      {editing && (
        <FilamentForm
          key={editing.id}
          value={editing}
          onCancel={() => setEditing(null)}
          onSave={async (f) => {
            await repo.filaments.save(f)
            setEditing(null)
          }}
        />
      )}
      <ul className="space-y-2">
        {filaments.filter((f) => !f.archived).map((f) => (
          <li key={f.id} className="flex items-center gap-3 rounded-lg bg-white p-3 shadow-sm dark:bg-zinc-900">
            <span aria-hidden className="h-5 w-5 shrink-0 rounded-full border border-zinc-300" style={{ background: f.colorHex }} />
            <span className="flex-1">
              {filamentLabel(f)} · {formatBRL(pricePerKgCents(f.pricePaidCents, f.spoolWeightG))}/kg
            </span>
            <button type="button" className={secondaryButtonCls} onClick={() => setEditing(f)}>Editar</button>
            {confirming === f.id ? (
              <>
                <button
                  type="button"
                  className={buttonCls}
                  onClick={() => {
                    setConfirming(null)
                    void repo.filaments.save({ ...f, archived: true })
                  }}
                >
                  Confirmar
                </button>
                <button type="button" className={secondaryButtonCls} onClick={() => setConfirming(null)}>Cancelar</button>
              </>
            ) : (
              <button type="button" className={secondaryButtonCls} onClick={() => setConfirming(f.id)}>Arquivar</button>
            )}
          </li>
        ))}
      </ul>
      {archived.length > 0 && (
        <details className="rounded-lg bg-white p-3 shadow-sm dark:bg-zinc-900">
          <summary className="cursor-pointer text-sm text-zinc-500">Arquivados ({archived.length})</summary>
          <ul className="mt-2 space-y-2">
            {archived.map((f) => (
              <li key={f.id} className="flex items-center gap-3">
                <span aria-hidden className="h-5 w-5 shrink-0 rounded-full border border-zinc-300" style={{ background: f.colorHex }} />
                <span className="flex-1 text-zinc-500">{filamentLabel(f)}</span>
                <button type="button" className={secondaryButtonCls} onClick={() => void repo.filaments.save({ ...f, archived: false })}>Restaurar</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
