import { useState } from 'react'
import { repos } from '../db/repo'
import { db } from '../db/db'
import type { Location } from '../domain/types'
import { Field, buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { dialogCls, noticeCls } from '../ui/layout'
import { formatG } from './format'
import { netFromGross, spoolRemaining, type SpoolView } from './stock'
import { parseBrNumber } from './importList'
import { consumeSpool, moveSpool, setSpoolStatus, weighSpool } from './stockService'

type Dialog = 'weigh' | 'consume' | 'move' | null

const toNumber = (text: string) => parseBrNumber(text) ?? Number(text.replace(',', '.'))
const parse = (text: string): number | null => {
  const n = toNumber(text)
  return text.trim() !== '' && Number.isFinite(n) ? n : null
}

function WeighDialog({ view, onDone }: { view: SpoolView; onDone: () => void }) {
  const [gross, setGross] = useState('')
  const [tare, setTare] = useState(String(view.spool.tareG))
  const grossG = parse(gross)
  const tareG = parse(tare)
  const net = grossG !== null && tareG !== null ? netFromGross(grossG, tareG) : null
  const delta = net !== null ? Math.round(net - view.remainingG) : null
  /** Balança abaixo da tara: o líquido daria negativo e gravaria 0 g. Só grava se a pessoa confirmar. */
  const below = grossG !== null && tareG !== null && grossG >= 0 && tareG >= 0 && grossG < tareG
  const invalid = grossG === null || grossG < 0 || tareG === null || tareG < 0
  const save = () => {
    if (grossG === null || tareG === null || invalid) return
    void weighSpool(view.spool.id, grossG, { tareG }).then(onDone)
  }
  return (
    <form
      aria-label="Pesar"
      className={`grid gap-x-4 gap-y-3 p-4 sm:grid-cols-2 ${dialogCls}`}
      onSubmit={(e) => {
        e.preventDefault()
        // com o peso abaixo da tara, o Enter não grava: só o botão "Gravar 0 g mesmo assim"
        if (!below) save()
      }}
    >
      <Field label="Peso na balança (g)">
        <input className={inputCls} inputMode="decimal" value={gross} onChange={(e) => setGross(e.target.value)} />
      </Field>
      <Field label="Tara (g)">
        <input className={inputCls} inputMode="decimal" value={tare} onChange={(e) => setTare(e.target.value)} />
      </Field>
      {net !== null && delta !== null && (
        <p className="sm:col-span-2" aria-live="polite">
          Líquido: {formatG(net)} (Δ {delta > 0 ? '+' : delta < 0 ? '−' : '±'}{formatG(Math.abs(delta))} do calculado)
        </p>
      )}
      {below && tareG !== null && (
        <p id={`weigh-below-${view.spool.id}`} role="alert" className={`sm:col-span-2 ${noticeCls}`}>
          O peso é menor que o carretel vazio (tara {formatG(tareG)}). Confira a balança ou a tara.
        </p>
      )}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        {below ? (
          <button type="button" className={buttonCls} onClick={save} aria-describedby={`weigh-below-${view.spool.id}`}>Gravar 0 g mesmo assim</button>
        ) : (
          <button className={buttonCls} disabled={invalid}>Confirmar</button>
        )}
        <button type="button" className={secondaryButtonCls} onClick={onDone}>Cancelar</button>
      </div>
    </form>
  )
}

function ConsumeDialog({ view, onDone }: { view: SpoolView; onDone: () => void }) {
  const [grams, setGrams] = useState('')
  const [note, setNote] = useState('')
  const g = parse(grams)
  const invalid = g === null || g <= 0
  return (
    <form
      aria-label="Consumir"
      className={`grid gap-x-4 gap-y-3 p-4 sm:grid-cols-2 ${dialogCls}`}
      onSubmit={(e) => {
        e.preventDefault()
        if (g === null || g <= 0) return
        void consumeSpool(view.spool.id, g, { note }).then(onDone)
      }}
    >
      <Field label="Gramas">
        <input className={inputCls} inputMode="decimal" value={grams} onChange={(e) => setGrams(e.target.value)} />
      </Field>
      <Field label="Nota">
        <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
        <button className={buttonCls} disabled={invalid} aria-describedby={invalid ? 'consume-hint' : undefined}>Confirmar</button>
        <button type="button" className={secondaryButtonCls} onClick={onDone}>Cancelar</button>
        {invalid && <p id="consume-hint" className="text-sm text-zinc-500">Informe as gramas, maiores que zero.</p>}
      </div>
    </form>
  )
}

function MoveDialog({ view, locations, onDone }: { view: SpoolView; locations: Location[]; onDone: () => void }) {
  const places = locations.filter((l) => !l.archived)
  const isTransit = (l: Location) => l.id === 'seed-location-transito' || l.name === 'Em trânsito'
  const ordered = [...places.filter(isTransit), ...places.filter((l) => !isTransit(l))]
  return (
    <div role="group" aria-label="Mover para" className={`flex flex-wrap gap-2 p-3 ${dialogCls}`}>
      {ordered.map((l) => (
        <button
          key={l.id}
          type="button"
          className={secondaryButtonCls}
          disabled={l.id === view.spool.locationId}
          onClick={() => void moveSpool(view.spool.id, l.id).then(onDone)}
        >
          {l.name}
        </button>
      ))}
      <button type="button" className={secondaryButtonCls} onClick={onDone}>Cancelar</button>
    </div>
  )
}

export function SpoolActions({ view, locations }: { view: SpoolView; locations: Location[] }) {
  const [dialog, setDialog] = useState<Dialog>(null)
  const [emptyPrompt, setEmptyPrompt] = useState(false)
  const id = view.spool.id

  const finish = (checkEmpty: boolean) => async () => {
    setDialog(null)
    if (!checkEmpty) return
    const events = (await repos(db).spoolEvents.list()).filter((e) => e.spoolId === id)
    const remaining = spoolRemaining(events)
    if (remaining !== null && remaining <= 0 && view.spool.status === 'active') setEmptyPrompt(true)
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={secondaryButtonCls} onClick={() => setDialog(dialog === 'weigh' ? null : 'weigh')}>Pesar</button>
        <button type="button" className={secondaryButtonCls} onClick={() => setDialog(dialog === 'consume' ? null : 'consume')}>Consumir</button>
        <button type="button" className={secondaryButtonCls} onClick={() => setDialog(dialog === 'move' ? null : 'move')}>Mover</button>
      </div>
      {dialog === 'weigh' && <WeighDialog view={view} onDone={() => void finish(true)()} />}
      {dialog === 'consume' && <ConsumeDialog view={view} onDone={() => void finish(true)()} />}
      {dialog === 'move' && <MoveDialog view={view} locations={locations} onDone={() => void finish(false)()} />}
      {emptyPrompt && (
        <div role="alert" className={`flex flex-wrap items-center gap-2 ${noticeCls}`}>
          <span>Rolo acabou?</span>
          <button
            type="button"
            className={buttonCls}
            onClick={() => {
              setEmptyPrompt(false)
              void setSpoolStatus(id, 'empty')
            }}
          >
            Marcar vazio
          </button>
          <button type="button" className={secondaryButtonCls} onClick={() => setEmptyPrompt(false)}>Não</button>
        </div>
      )}
    </div>
  )
}
