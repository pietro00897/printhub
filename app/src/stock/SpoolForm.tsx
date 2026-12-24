import { useState } from 'react'
import type { Filament, Location, Spool } from '../domain/types'
import { filamentLabel } from '../quote/form'
import { Field, NumberInput, TextInput, buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { focusFirstInvalid } from '../ui/formValidity'
import { surfaceCls } from '../ui/layout'
import { createSpools } from './stockService'
import { DraftNotice } from '../draft/DraftNotice'
import { useDraft } from '../draft/useDraft'
import { sortFilaments } from '../filaments/sort'

const DEFAULT_TARE_G = 200
const QUANTITY_ERROR = 'Use um número inteiro de 1 a 50.'

export function SpoolForm({
  filaments, locations, spools, defaultLocationId, onDone,
}: {
  filaments: Filament[]
  locations: Location[]
  spools: Spool[]
  defaultLocationId?: string | null
  onDone: () => void
}) {
  const active = sortFilaments(filaments.filter((f) => !f.archived))
  const places = locations.filter((l) => !l.archived)
  const { value: v, setValue: setV, recovered, clear, discard } = useDraft('spool:new', () => ({
    filamentId: active[0]?.id ?? '',
    locationId: defaultLocationId && places.some((l) => l.id === defaultLocationId) ? defaultLocationId : (places[0]?.id ?? ''),
    initialNetG: null as number | null,
    tareG: null as number | null,
    quantity: 1,
    notes: '',
  }))
  const { filamentId, locationId, initialNetG, tareG, quantity, notes } = v
  const patch = (p: Partial<typeof v>) => setV((cur) => ({ ...cur, ...p }))
  const setFilamentId = (id: string) => patch({ filamentId: id })
  const setLocationId = (id: string) => patch({ locationId: id })
  const setInitialNetG = (n: number | null) => patch({ initialNetG: n })
  const setTareG = (n: number | null) => patch({ tareG: n })
  const setQuantity = (n: number) => patch({ quantity: n })
  const setNotes = (t: string) => patch({ notes: t })
  const [busy, setBusy] = useState(false)

  const filament = active.find((f) => f.id === filamentId)
  const lastTare = spools
    .filter((s) => s.filamentId === filamentId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.tareG
  const net = initialNetG ?? filament?.spoolWeightG ?? 1000
  const tare = tareG ?? lastTare ?? DEFAULT_TARE_G
  // Quantidade de rolos: inteiro de 1 a 50 ("2,5" não passa; antes virava 2 sem aviso).
  const quantityOk = Number.isInteger(quantity) && quantity >= 1 && quantity <= 50
  const valid = !!filament && !!locationId && net > 0 && tare >= 0 && quantityOk

  return (
    <form
      aria-label="Novo rolo"
      className={`grid gap-x-4 gap-y-3 p-4 md:grid-cols-2 ${surfaceCls}`}
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid || busy || focusFirstInvalid(e.currentTarget)) return
        setBusy(true)
        void (async () => {
          await createSpools({ filamentId, locationId, initialNetG: net, tareG: tare, notes, quantity })
          clear()
          onDone()
        })()
      }}
    >
      <div className="md:col-span-2 empty:hidden"><DraftNotice recovered={recovered} onDiscard={() => { discard(); onDone() }} /></div>
      <Field label="Filamento">
        <select
          className={inputCls}
          value={filamentId}
          onChange={(e) => {
            setFilamentId(e.target.value)
            setInitialNetG(null)
            setTareG(null)
          }}
        >
          {active.map((f) => <option key={f.id} value={f.id}>{filamentLabel(f)}</option>)}
        </select>
      </Field>
      <Field label="Local">
        <select className={inputCls} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
          {places.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </Field>
      <NumberInput key={`net-${filamentId}`} label="Peso líquido inicial (g)" min={1} value={net} onChange={setInitialNetG} />
      <NumberInput key={`tare-${filamentId}`} label="Tara (g)" min={0} value={tare} onChange={setTareG} />
      <NumberInput label="Quantidade" value={quantity} onChange={setQuantity} error={quantityOk ? undefined : QUANTITY_ERROR} />
      <TextInput label="Notas" value={notes} onChange={setNotes} />
      <div className="flex flex-wrap items-center gap-2 md:col-span-2">
        <button className={buttonCls} disabled={!valid || busy} aria-describedby={valid ? undefined : 'spool-save-hint'}>Salvar</button>
        <button type="button" className={secondaryButtonCls} onClick={() => { discard(); onDone() }}>Cancelar</button>
        {!valid && <p id="spool-save-hint" className="text-sm text-zinc-500">Escolha o filamento, o local e uma quantidade de 1 a 50.</p>}
      </div>
    </form>
  )
}
