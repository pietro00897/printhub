import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { getDeviceLocation, setDeviceLocation } from '../db/deviceLocation'
import { repo } from '../db/repo'
import { newId } from '../domain/ids'
import type { Location } from '../domain/types'
import { usableLocationId } from '../stock/stock'
import { swapLocationOrder } from '../stock/stockService'
import { TextInput, buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { ArrowDownIcon, ArrowUpIcon } from '../ui/icons'
import { SectionTitle, listCls, noticeCls, rowCls } from '../ui/layout'

function NameInput({ location }: { location: Location }) {
  const [name, setName] = useState(location.name)
  return (
    <input
      aria-label={`Nome do local ${location.name}`}
      className={inputCls}
      value={name}
      onChange={(e) => setName(e.target.value)}
      onBlur={() => {
        const next = name.trim()
        if (!next) setName(location.name)
        else if (next !== location.name) void repo.locations.update(location.id, (l) => ({ ...l, name: next }))
      }}
    />
  )
}

export function LocationsSection() {
  const locations = useLiveQuery(() => repo.locations.list(), [])
  const spools = useLiveQuery(() => repo.spools.list(), []) ?? []
  const deviceId = useLiveQuery(() => getDeviceLocation(), [])
  const [newName, setNewName] = useState('')
  const [blocked, setBlocked] = useState<string | null>(null)
  if (!locations) return null

  const sorted = [...locations].sort((a, b) => a.order - b.order)
  const visible = sorted.filter((l) => !l.archived)
  const archived = sorted.filter((l) => l.archived)
  const activeIn = (id: string) => spools.filter((s) => s.locationId === id && s.status === 'active').length

  const swap = (a: Location, b: Location) => swapLocationOrder(a.id, b.id)
  const archive = async (l: Location) => {
    const n = activeIn(l.id)
    if (n > 0) {
      setBlocked(`Mova os ${n} rolos ativos antes de arquivar ${l.name}`)
      return
    }
    setBlocked(null)
    await repo.locations.update(l.id, (x) => ({ ...x, archived: true }))
    if (deviceId === l.id) await setDeviceLocation(null)
  }
  const add = async () => {
    const name = newName.trim()
    if (!name) return
    const order = Math.max(-1, ...locations.map((l) => l.order)) + 1
    await repo.locations.save({ id: newId(), updatedAt: '', deleted: false, name, order, archived: false })
    setNewName('')
  }

  return (
    <section className="space-y-4">
      <SectionTitle>Locais</SectionTitle>
      <label className="block space-y-1">
        <span className="text-[13px] font-medium text-zinc-500">Este aparelho fica em</span>
        <select
          className={inputCls}
          value={usableLocationId(locations, deviceId) ?? ''}
          onChange={(e) => void setDeviceLocation(e.target.value || null)}
        >
          <option value="">Nenhum</option>
          {visible.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </label>
      {blocked && <p role="alert" className={noticeCls}>{blocked}</p>}
      <ul className={listCls}>
        {visible.map((l, i) => (
          <li key={l.id} className={`${rowCls} flex flex-wrap items-center gap-2 py-2`}>
            <div className="min-w-0 basis-full md:basis-0 md:flex-1"><NameInput location={l} /></div>
            <button type="button" className={secondaryButtonCls} aria-label={`Subir ${l.name}`} disabled={i === 0} onClick={() => void swap(l, visible[i - 1])}><ArrowUpIcon size={16} /></button>
            <button type="button" className={secondaryButtonCls} aria-label={`Descer ${l.name}`} disabled={i === visible.length - 1} onClick={() => void swap(l, visible[i + 1])}><ArrowDownIcon size={16} /></button>
            <button type="button" className={secondaryButtonCls} aria-label={`Arquivar ${l.name}`} onClick={() => void archive(l)}>Arquivar</button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-[1_1_12rem]"><TextInput label="Novo local" value={newName} onChange={setNewName} /></div>
        <button type="button" className={buttonCls} onClick={() => void add()}>Adicionar local</button>
      </div>
      {archived.length > 0 && (
        <details>
          <summary className="cursor-pointer font-semibold">Arquivados ({archived.length})</summary>
          <ul className={`mt-3 ${listCls}`}>
            {archived.map((l) => (
              <li key={l.id} className={`${rowCls} flex items-center justify-between py-2`}>
                <span>{l.name}</span>
                <button type="button" className={secondaryButtonCls} aria-label={`Restaurar ${l.name}`} onClick={() => void repo.locations.update(l.id, (x) => ({ ...x, archived: false }))}>Restaurar</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
