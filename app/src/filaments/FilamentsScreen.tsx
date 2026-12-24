import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { repo } from '../db/repo'
import { newId } from '../domain/ids'
import { formatBRL, pricePerKgCents } from '../domain/money'
import type { Filament } from '../domain/types'
import { filamentLabel } from '../quote/form'
import { PlusIcon } from '../ui/icons'
import { EmptyState, PageHeader, Swatch, listCls, rowCls, surfaceCls } from '../ui/layout'
import { Field, MoneyInput, NumberInput, TextInput, buttonCls, secondaryButtonCls } from '../ui/fields'
import { focusFirstInvalid } from '../ui/formValidity'
import { DraftNotice } from '../draft/DraftNotice'
import { useDraft } from '../draft/useDraft'
import { suggestHexForName } from './colorNames'
import { sortFilaments } from './sort'

const BLANK_HEX = '#000000'

const joinPt = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} e ${xs[xs.length - 1]}`)

/** O que falta para salvar; vazio quando dá para salvar. Preço zero zeraria o custo do filamento nos orçamentos. */
function filamentMissing(f: Filament): string {
  const parts: string[] = []
  if (!f.brand.trim()) parts.push('a marca')
  if (!(f.pricePaidCents > 0)) parts.push('o preço pago (maior que zero)')
  if (!(f.spoolWeightG > 0)) parts.push('um peso de rolo maior que zero')
  return parts.length ? `Informe ${joinPt(parts)}.` : ''
}

const blank = (): Filament => ({
  id: newId(), brand: '', type: 'PLA', colorName: '', colorHex: BLANK_HEX,
  pricePaidCents: 0, spoolWeightG: 1000, archived: false, updatedAt: '', deleted: false,
})

function FilamentForm({ value, isNew, onSave, onCancel }: { value: Filament; isNew: boolean; onSave: (f: Filament) => Promise<void>; onCancel: () => void }) {
  const { value: f, setValue: setF, recovered, clear, discard } = useDraft(`filament:${isNew ? 'new' : value.id}`, () => value)
  const missing = filamentMissing(f)
  const invalid = missing !== ''
  /** Trocar o nome da cor sugere a amostra, enquanto ela for a padrão ou a que o próprio nome anterior sugeriu. */
  const setColorName = (colorName: string) => {
    const auto = f.colorHex.toLowerCase() === BLANK_HEX || f.colorHex.toLowerCase() === suggestHexForName(f.colorName)
    const hex = auto ? (suggestHexForName(colorName) ?? (isNew ? BLANK_HEX : f.colorHex)) : f.colorHex
    setF({ ...f, colorName, colorHex: hex })
  }
  return (
    <form
      aria-label="Filamento"
      className={`grid gap-x-4 gap-y-3 p-4 md:grid-cols-2 ${surfaceCls}`}
      onSubmit={(e) => {
        e.preventDefault()
        if (focusFirstInvalid(e.currentTarget) || invalid) return
        void onSave(f).then(clear)
      }}
    >
      <div className="md:col-span-2 empty:hidden"><DraftNotice recovered={recovered} onDiscard={() => { discard(); onCancel() }} /></div>
      <TextInput label="Marca" value={f.brand} onChange={(brand) => setF({ ...f, brand })} />
      <TextInput label="Tipo" value={f.type} onChange={(type) => setF({ ...f, type })} />
      <TextInput label="Cor" value={f.colorName} onChange={setColorName} />
      <Field label="Cor (amostra)">
        <input type="color" className="h-[42px] w-full cursor-pointer rounded-lg border border-zinc-300 bg-white p-1 dark:border-zinc-700 dark:bg-zinc-900" value={f.colorHex} onChange={(e) => setF({ ...f, colorHex: e.target.value })} />
      </Field>
      <MoneyInput label="Preço pago" min={0} cents={f.pricePaidCents} onChange={(pricePaidCents) => setF({ ...f, pricePaidCents })} />
      <NumberInput label="Peso do rolo (g)" min={1} value={f.spoolWeightG} onChange={(spoolWeightG) => setF({ ...f, spoolWeightG })} />
      <div className="flex flex-wrap items-center gap-2 md:col-span-2">
        <button className={buttonCls} disabled={invalid} aria-describedby={invalid ? 'filament-save-hint' : undefined}>Salvar</button>
        <button type="button" className={secondaryButtonCls} onClick={() => { discard(); onCancel() }}>Cancelar</button>
        {invalid && <p id="filament-save-hint" className="text-sm text-zinc-500">{missing}</p>}
      </div>
    </form>
  )
}

export function FilamentsScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const filaments = useLiveQuery(() => repo.filaments.list(), []) ?? []
  // Qual formulário está aberto ('new' ou o id do filamento) também é rascunho.
  const { value: editingId, setValue: setEditingId } = useDraft<string | null>('filament:open', () => null)
  const [newBlank, setNewBlank] = useState<Filament | null>(() => (editingId === 'new' ? blank() : null))
  const editing = editingId === 'new' ? newBlank : (filaments.find((x) => x.id === editingId) ?? null)
  const openNew = () => {
    setNewBlank(blank())
    setEditingId('new')
  }
  const setEditing = (f: Filament | null) => setEditingId(f ? f.id : null)
  const [confirming, setConfirming] = useState<string | null>(null)
  const archived = sortFilaments(filaments.filter((f) => f.archived))
  const active = sortFilaments(filaments.filter((f) => !f.archived))
  const newButton = (
    <button type="button" className={buttonCls} onClick={openNew}>
      <PlusIcon />
      Novo filamento
    </button>
  )

  return (
    <div className="space-y-4">
      {embedded ? <div className="flex justify-end">{newButton}</div> : <PageHeader title="Filamentos" action={newButton} />}
      {editing && (
        <FilamentForm
          key={editing.id}
          value={editing}
          isNew={editingId === 'new'}
          onCancel={() => setEditing(null)}
          onSave={async (f) => {
            await repo.filaments.save(f)
            setEditing(null)
          }}
        />
      )}
      {active.length === 0 && !editing && <EmptyState>Nenhum filamento no catálogo. Use Novo filamento para cadastrar o primeiro.</EmptyState>}
      {active.length > 0 && (
        <ul className={listCls}>
          {active.map((f) => (
            <li key={f.id} className={`${rowCls} flex flex-wrap items-center gap-x-3 gap-y-2`}>
              <Swatch color={f.colorHex} />
              <span className="min-w-0 flex-[1_1_12rem]">
                {filamentLabel(f)} · <span className="num">{formatBRL(pricePerKgCents(f.pricePaidCents, f.spoolWeightG))}/kg</span>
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
      )}
      {archived.length > 0 && (
        <details className={`p-4 ${surfaceCls}`}>
          <summary className="cursor-pointer font-semibold">Arquivados ({archived.length})</summary>
          <ul className="mt-3 space-y-2">
            {archived.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-3">
                <Swatch color={f.colorHex} />
                <span className="min-w-0 flex-[1_1_10rem] text-zinc-500">{filamentLabel(f)}</span>
                <button type="button" className={secondaryButtonCls} onClick={() => void repo.filaments.save({ ...f, archived: false })}>Restaurar</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
