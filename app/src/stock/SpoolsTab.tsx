import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getDeviceLocation } from '../db/deviceLocation'
import type { Filament, SpoolStatus } from '../domain/types'
import { filamentLabel } from '../quote/form'
import { buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { PlusIcon } from '../ui/icons'
import { Chip, EmptyState, Swatch, WeightBar, h2Cls, listCls, rowCls, surfaceCls } from '../ui/layout'
import { formatG, formatKg } from './format'
import { SpoolActions } from './SpoolActions'
import { SpoolForm } from './SpoolForm'
import { compareCodes, duplicateCodes, isLowStock, usableLocationId, type SpoolView } from './stock'
import { useStock } from './useStock'
import { useDraft } from '../draft/useDraft'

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
  // O formulário de novo rolo aberto também é rascunho: trocar de aba e voltar o reabre como estava.
  const { value: adding, setValue: setAdding } = useDraft('spool:new:open', () => false)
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
  // Dentro de cada local, os rolos vêm pelo código em ordem natural (R-2 antes de R-10).
  const shown = views.filter(matches).sort((a, b) => compareCodes(a.spool.code, b.spool.code))
  const groups = locations
    .map((l) => ({ location: l, items: shown.filter((v) => v.spool.locationId === l.id) }))
    .filter((g) => g.items.length > 0)
  const known = new Set(locations.map((l) => l.id))
  const orphans = shown.filter((v) => !known.has(v.spool.locationId))
  if (orphans.length) groups.push({ location: { id: '?', name: 'Sem local', order: 999, archived: false, updatedAt: '', deleted: false }, items: orphans })

  const stocked = filaments.filter((f) => byFilament.has(f.id))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="num w-full font-medium sm:w-auto">{countLabel(activeViews.length)} · {formatKg(activeTotal)}</p>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
          <Link to="/estoque/lancar?modo=texto" className={secondaryButtonCls}>Lançar por texto</Link>
          <Link to="/estoque/lancar" className={secondaryButtonCls}>Lançar lista</Link>
          <button type="button" className={`${buttonCls} col-span-2 sm:col-span-1`} onClick={() => setAdding(true)}>
            <PlusIcon />
            Novo rolo
          </button>
        </div>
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
      {views.length === 0 && (
        <EmptyState
          action={
            <div className="flex flex-wrap gap-2">
              <Link to="/estoque/lancar?modo=texto" className={buttonCls}>Lançar por texto</Link>
              <Link to="/estoque/lancar" className={secondaryButtonCls}>Lançar lista</Link>
            </div>
          }
        >
          Nenhum rolo cadastrado. Escreva o que comprou ou cole sua planilha para lançar tudo de uma vez, ou use Novo rolo.
        </EmptyState>
      )}
      {views.length > 0 && shown.length === 0 && <EmptyState>Nenhum rolo encontrado com esses filtros.</EmptyState>}
      {groups.map(({ location, items }) => (
        <section key={location.id} aria-label={location.name} className="space-y-2 pt-2">
          <h2 className={h2Cls}>
            {location.name} <span className="num font-normal text-zinc-500">· {countLabel(items.length)} · {formatKg(items.reduce((s, v) => s + v.remainingG, 0))}</span>
          </h2>
          <ul className={listCls}>
            {items.map((v) => {
              const f = filamentById.get(v.spool.filamentId)
              const pct = Math.round(v.pct * 100)
              const low = v.spool.status === 'active' && isLowStock(v.remainingG, settings)
              const color = f?.colorHex ?? '#999999'
              return (
                <li key={v.spool.id} className={rowCls}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Swatch color={color} />
                    <Link
                      to={`/rolo/${v.spool.id}`}
                      className="-my-1 min-w-0 flex-[1_1_12rem] rounded-lg py-1 transition-colors duration-150 hover:bg-zinc-900/[0.04] dark:hover:bg-white/[0.05]"
                    >
                      <span className="font-medium">{v.spool.code}</span>
                      {dups.has(v.spool.code) && <span className="ml-2 align-middle"><Chip tone="warn">código repetido</Chip></span>}
                      <span className="ml-2">{f ? filamentLabel(f) : 'Filamento removido'}</span>
                    </Link>
                    {low && <Chip tone="bad">estoque baixo</Chip>}
                    <span className="num whitespace-nowrap font-medium">{formatG(v.remainingG)}</span>
                  </div>
                  <div className="mt-2">
                    <WeightBar pct={pct} color={color} low={low} label={`Restante ${v.spool.code}`} />
                  </div>
                  {v.spool.status === 'active' && <div className="mt-3"><SpoolActions view={v} locations={locations} /></div>}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      {stocked.length > 0 && (
        <details className={`p-4 ${surfaceCls}`}>
          <summary className="cursor-pointer font-semibold">Total por filamento</summary>
          <ul className="mt-3 space-y-2">
            {stocked.map((f) => {
              const total = byFilament.get(f.id) ?? 0
              return (
                <li key={f.id} className="flex items-center gap-3">
                  <Swatch color={f.colorHex} size={16} />
                  <span className="flex-1">{filamentLabel(f)}</span>
                  <span className="num">{formatG(total)}</span>
                  {isLowStock(total, settings) && <Chip tone="bad">estoque baixo</Chip>}
                </li>
              )
            })}
          </ul>
        </details>
      )}


    </div>
  )
}
