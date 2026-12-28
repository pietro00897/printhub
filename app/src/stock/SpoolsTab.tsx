import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getDeviceLocation } from '../db/deviceLocation'
import type { Filament, SpoolStatus } from '../domain/types'
import { formatBRL } from '../domain/money'
import { filamentLabel } from '../quote/form'
import { buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { PlusIcon } from '../ui/icons'
import { Chip, EmptyState, Swatch, WeightBar, h2Cls, listCls, rowCls, surfaceCls } from '../ui/layout'
import { formatG, formatKg } from './format'
import { SpoolActions } from './SpoolActions'
import { SpoolForm } from './SpoolForm'
import { sortFilaments } from '../filaments/sort'
import { matchesWords, searchWords } from './search'
import { compareCodes, duplicateCodes, isLowStock, stockValue, usableLocationId, type SpoolView } from './stock'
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
  const [lowOnly, setLowOnly] = useState(false)

  if (!stock) return <p>Carregando…</p>
  const { views, locations, filaments, byFilament, settings } = stock
  const filamentById = new Map<string, Filament>(filaments.map((f) => [f.id, f]))
  const dups = duplicateCodes(views.map((v) => v.spool))

  const activeViews = views.filter((v) => v.spool.status === 'active')
  const activeTotal = activeViews.reduce((sum, v) => sum + v.remainingG, 0)
  const value = stockValue(views, filaments)

  const archivedIds = new Set(locations.filter((l) => l.archived).map((l) => l.id))
  const words = searchWords(query)
  const isLow = (v: SpoolView) => v.spool.status === 'active' && isLowStock(v.remainingG, settings)
  const lowCount = activeViews.filter(isLow).length
  const matches = (v: SpoolView) => {
    if (lowOnly) {
      if (!isLow(v)) return false
    } else if (v.spool.status !== status) return false
    if (locationFilter === ARCHIVED_LOCATIONS) {
      if (!archivedIds.has(v.spool.locationId)) return false
    } else if (locationFilter && v.spool.locationId !== locationFilter) return false
    if (!words.length) return true
    const f = filamentById.get(v.spool.filamentId)
    return matchesWords(`${v.spool.code} ${f ? filamentLabel(f) : ''}`, words)
  }
  // Dentro de cada local, os rolos vêm pelo código em ordem natural (R-2 antes de R-10).
  const shown = views.filter(matches).sort((a, b) => compareCodes(a.spool.code, b.spool.code))
  const groups = locations
    .map((l) => ({ location: l, items: shown.filter((v) => v.spool.locationId === l.id) }))
    .filter((g) => g.items.length > 0)
  const known = new Set(locations.map((l) => l.id))
  const orphans = shown.filter((v) => !known.has(v.spool.locationId))
  if (orphans.length) groups.push({ location: { id: '?', name: 'Sem local', order: 999, archived: false, updatedAt: '', deleted: false }, items: orphans })

  const stocked = sortFilaments(filaments.filter((f) => byFilament.has(f.id)))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 sm:w-auto">
          <div className="m-0">
            <p className="num m-0 font-medium">{countLabel(activeViews.length)} · {formatKg(activeTotal)}</p>
            {activeViews.length > 0 && (
              <p className="m-0 text-sm text-zinc-500" data-testid="stock-value">
                Valor em estoque: <span className="num font-medium text-zinc-900 dark:text-zinc-100">{formatBRL(value.cents)}</span>
              </p>
            )}
          </div>
          {(lowCount > 0 || lowOnly) && (
            <button
              type="button"
              aria-pressed={lowOnly}
              title={lowOnly ? 'Mostrar todos os rolos' : 'Mostrar só os rolos com estoque baixo'}
              className={`${secondaryButtonCls} text-red-800 dark:text-red-300 aria-pressed:border-red-700 aria-pressed:bg-red-50 dark:aria-pressed:border-red-400 dark:aria-pressed:bg-red-950`}
              onClick={() => setLowOnly((x) => !x)}
            >
              <span className="num">Acabando ({lowCount})</span>
            </button>
          )}
        </div>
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
        <select aria-label="Status" className={inputCls} value={status} disabled={lowOnly} onChange={(e) => setStatus(e.target.value as SpoolStatus)}>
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
      {views.length > 0 && shown.length === 0 && <EmptyState>{lowOnly ? 'Nenhum rolo acabando com esses filtros.' : 'Nenhum rolo encontrado com esses filtros.'}</EmptyState>}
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
