import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getDeviceLocation } from '../db/deviceLocation'
import type { Filament, SpoolStatus } from '../domain/types'
import { filamentLabel } from '../quote/form'
import { buttonCls, inputCls } from '../ui/fields'
import { formatG, formatKg } from './format'
import { SpoolActions } from './SpoolActions'
import { SpoolForm } from './SpoolForm'
import { duplicateCodes, isLowStock, usableLocationId, type SpoolView } from './stock'
import { useStock } from './useStock'

const STATUS_OPTIONS: { value: SpoolStatus; label: string }[] = [
  { value: 'active', label: 'Ativos' },
  { value: 'empty', label: 'Vazios' },
  { value: 'archived', label: 'Arquivados' },
]

const ARCHIVED_LOCATIONS = '__archived'

const countLabel = (n: number) => `${n} ${n === 1 ? 'rolo' : 'rolos'}`

export function SpoolsTab() {
  const stock = useStock()
  const deviceLocationId = useLiveQuery(() => getDeviceLocation(), [])
  const [adding, setAdding] = useState(false)
  const [locationFilter, setLocationFilter] = useState('')
  const [status, setStatus] = useState<SpoolStatus>('active')
  const [query, setQuery] = useState('')

  if (!stock) return <p>Carregando…</p>
  const { views, locations, filaments, byFilament, settings } = stock
  const filamentById = new Map<string, Filament>(filaments.map((f) => [f.id, f]))
  const dups = duplicateCodes(views.map((v) => v.spool))

  const activeViews = views.filter((v) => v.spool.status === 'active')
  const activeTotal = activeViews.reduce((sum, v) => sum + v.remainingG, 0)

  const archivedIds = new Set(locations.filter((l) => l.archived).map((l) => l.id))
  const q = query.trim().toLowerCase()
  const matches = (v: SpoolView) => {
    if (v.spool.status !== status) return false
    if (locationFilter === ARCHIVED_LOCATIONS) {
      if (!archivedIds.has(v.spool.locationId)) return false
    } else if (locationFilter && v.spool.locationId !== locationFilter) return false
    if (!q) return true
    const f = filamentById.get(v.spool.filamentId)
    const hay = `${v.spool.code} ${f ? filamentLabel(f) : ''}`.toLowerCase()
    return hay.includes(q)
  }
  const shown = views.filter(matches)
  const groups = locations
    .map((l) => ({ location: l, items: shown.filter((v) => v.spool.locationId === l.id) }))
    .filter((g) => g.items.length > 0)
  const known = new Set(locations.map((l) => l.id))
  const orphans = shown.filter((v) => !known.has(v.spool.locationId))
  if (orphans.length) groups.push({ location: { id: '?', name: 'Sem local', order: 999, archived: false, updatedAt: '', deleted: false }, items: orphans })

  const stocked = filaments.filter((f) => byFilament.has(f.id))

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="font-medium">{countLabel(activeViews.length)} · {formatKg(activeTotal)}</p>
        <button type="button" className={buttonCls} onClick={() => setAdding(true)}>Novo rolo</button>
      </div>
      {adding && (
        <SpoolForm
          filaments={filaments}
          locations={locations}
          spools={views.map((v) => v.spool)}
          defaultLocationId={usableLocationId(locations, deviceLocationId)}
          onDone={() => setAdding(false)}
        />
      )}
      <div className="grid gap-2 sm:grid-cols-3">
        <select aria-label="Local" className={inputCls} value={locationFilter} onChange={(e) => setLocationFilter(e.target.value)}>
          <option value="">Todos</option>
          {locations.filter((l) => !l.archived).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          {archivedIds.size > 0 && <option value={ARCHIVED_LOCATIONS}>Arquivados</option>}
        </select>
        <input aria-label="Busca" type="search" placeholder="Buscar tipo, cor, marca ou código" className={inputCls} value={query} onChange={(e) => setQuery(e.target.value)} />
        <select aria-label="Status" className={inputCls} value={status} onChange={(e) => setStatus(e.target.value as SpoolStatus)}>
          {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
      {views.length === 0 && <p className="text-zinc-500">Nenhum rolo cadastrado. Toque em Novo rolo.</p>}
      {views.length > 0 && shown.length === 0 && <p className="text-zinc-500">Nenhum rolo encontrado com esses filtros.</p>}
      {groups.map(({ location, items }) => (
        <section key={location.id} aria-label={location.name} className="space-y-2">
          <h2 className="text-sm font-semibold text-zinc-600 dark:text-zinc-300">
            {location.name} · {countLabel(items.length)} · {formatKg(items.reduce((s, v) => s + v.remainingG, 0))}
          </h2>
          <ul className="space-y-2">
            {items.map((v) => {
              const f = filamentById.get(v.spool.filamentId)
              const pct = Math.round(v.pct * 100)
              return (
                <li key={v.spool.id} className="rounded-lg bg-white p-3 shadow-sm dark:bg-zinc-900">
                  <div className="flex items-center gap-3">
                    <span aria-hidden className="h-5 w-5 shrink-0 rounded-full border border-zinc-300" style={{ background: f?.colorHex ?? '#999999' }} />
                    <Link to={`/rolo/${v.spool.id}`} className="flex-1">
                      <span className="font-medium">{v.spool.code}</span>
                      {dups.has(v.spool.code) && <span className="ml-2 rounded bg-amber-100 px-1.5 text-xs text-amber-800">código repetido</span>}
                      <span className="ml-2">{f ? filamentLabel(f) : 'Filamento removido'}</span>
                    </Link>
                    <span className="whitespace-nowrap">{formatG(v.remainingG)}</span>
                    {v.spool.status === 'active' && isLowStock(v.remainingG, settings) && (
                      <span className="rounded bg-amber-100 px-1.5 text-xs text-amber-800">estoque baixo</span>
                    )}
                  </div>
                  <div
                    role="progressbar"
                    aria-label={`Restante ${v.spool.code}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={pct}
                    className="mt-2 h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700"
                  >
                    <div className="h-full bg-orange-500" style={{ width: `${pct}%` }} />
                  </div>
                  {v.spool.status === 'active' && <div className="mt-2"><SpoolActions view={v} locations={locations} /></div>}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      {stocked.length > 0 && (
        <details className="rounded-lg bg-white p-3 shadow-sm dark:bg-zinc-900">
          <summary className="cursor-pointer text-sm text-zinc-500">Total por filamento</summary>
          <ul className="mt-2 space-y-1">
            {stocked.map((f) => {
              const total = byFilament.get(f.id) ?? 0
              return (
                <li key={f.id} className="flex items-center gap-3">
                  <span aria-hidden className="h-4 w-4 shrink-0 rounded-full border border-zinc-300" style={{ background: f.colorHex }} />
                  <span className="flex-1">{filamentLabel(f)}</span>
                  <span>{formatG(total)}</span>
                  {isLowStock(total, settings) && <span className="rounded bg-amber-100 px-1.5 text-xs text-amber-800">estoque baixo</span>}
                </li>
              )
            })}
          </ul>
        </details>
      )}
    </div>
  )
}
