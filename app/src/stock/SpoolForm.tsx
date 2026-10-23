import { useState } from 'react'
import type { Filament, Location, Spool } from '../domain/types'
import { filamentLabel } from '../quote/form'
import { Field, NumberInput, TextInput, buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { surfaceCls } from '../ui/layout'
import { createSpools } from './stockService'

const DEFAULT_TARE_G = 200

export function SpoolForm({
  filaments, locations, spools, defaultLocationId, onDone,
}: {
  filaments: Filament[]
  locations: Location[]
  spools: Spool[]
  defaultLocationId?: string | null
  onDone: () => void
}) {
  const active = filaments.filter((f) => !f.archived)
  const places = locations.filter((l) => !l.archived)
  const [filamentId, setFilamentId] = useState(active[0]?.id ?? '')
  const [locationId, setLocationId] = useState(defaultLocationId && places.some((l) => l.id === defaultLocationId) ? defaultLocationId : (places[0]?.id ?? ''))
  const [initialNetG, setInitialNetG] = useState<number | null>(null)
  const [tareG, setTareG] = useState<number | null>(null)
  const [quantity, setQuantity] = useState(1)
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)

  const filament = active.find((f) => f.id === filamentId)
  const lastTare = spools
    .filter((s) => s.filamentId === filamentId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.tareG
  const net = initialNetG ?? filament?.spoolWeightG ?? 1000
  const tare = tareG ?? lastTare ?? DEFAULT_TARE_G
  const valid = !!filament && !!locationId && net > 0 && tare >= 0 && quantity >= 1 && quantity <= 50

  return (
    <form
      aria-label="Novo rolo"
      className={`grid gap-x-4 gap-y-3 p-4 md:grid-cols-2 ${surfaceCls}`}
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid || busy) return
        setBusy(true)
        void (async () => {
          await createSpools({ filamentId, locationId, initialNetG: net, tareG: tare, notes, quantity })
          onDone()
        })()
      }}
    >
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
      <NumberInput key={`net-${filamentId}`} label="Peso líquido inicial (g)" value={net} onChange={setInitialNetG} />
      <NumberInput key={`tare-${filamentId}`} label="Tara (g)" value={tare} onChange={setTareG} />
      <NumberInput label="Quantidade" value={quantity} onChange={setQuantity} />
      <TextInput label="Notas" value={notes} onChange={setNotes} />
      <div className="flex flex-wrap items-center gap-2 md:col-span-2">
        <button className={buttonCls} disabled={!valid || busy} aria-describedby={valid ? undefined : 'spool-save-hint'}>Salvar</button>
        <button type="button" className={secondaryButtonCls} onClick={onDone}>Cancelar</button>
        {!valid && <p id="spool-save-hint" className="text-sm text-zinc-500">Escolha o filamento, o local e uma quantidade de 1 a 50.</p>}
      </div>
    </form>
  )
}
