import { useLiveQuery } from 'dexie-react-hooks'
import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { repo } from '../db/repo'
import type { Agent, PrinterLoad } from '../domain/types'
import { filamentLabel } from '../quote/form'
import { formatG } from '../stock/format'
import { isLowStock, usableLocationId, type SpoolView } from '../stock/stock'
import { useStock, type StockData } from '../stock/useStock'
import { Modal } from '../ui/Modal'
import { buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { Chip, EmptyState, SectionTitle, Swatch, WeightBar, listCls, rowCls } from '../ui/layout'
import { buildPickerGroups, type PickerItem } from './loadView'
import { slotLabel } from './loadedSpool'
import { marcar, remover, useLoads } from './loads'
import { printerCapabilities } from './printersClient'

const SEARCH_MIN = 8
const lower = (s: string) => s.toLowerCase()

function Picker({
  printerId, printerName, tool, ifs, locationId, stock, loads, printerNames, ifsOf, onPick, onRemove, onClose,
}: {
  printerId: string
  printerName: string
  tool: number
  ifs: boolean
  locationId: string | null
  stock: StockData
  loads: PrinterLoad[]
  printerNames: Map<string, string>
  ifsOf: (printerId: string) => boolean
  onPick: (view: SpoolView) => void
  onRemove: () => void
  onClose: () => void
}) {
  const titleId = useId()
  const [query, setQuery] = useState('')
  const title = `Rolo no ${lower(slotLabel(tool, ifs))} · ${printerName}`
  const active = stock.views.filter((v) => v.spool.status === 'active')
  const hasCurrent = loads.some((l) => !l.deleted && l.printerId === printerId && l.tool === tool)
  const groups = buildPickerGroups({
    views: stock.views, filaments: stock.filaments, loads, here: { printerId, tool },
    usableLocationId: usableLocationId(stock.locations, locationId), query,
  })
  const itemLabel = (it: PickerItem) => {
    const low = !it.empty && isLowStock(it.view.remainingG, stock.settings)
    const where = it.loadedAt && !it.current ? `carregado em ${printerNames.get(it.loadedAt.printerId) ?? 'outra impressora'}` : ''
    return [it.view.spool.code, it.label, `${formatG(it.view.remainingG)} restantes`, it.empty ? 'vazio' : low ? 'acabando' : '', it.current ? 'atual' : '', where]
      .filter(Boolean)
      .join(', ')
  }
  return (
    <Modal labelledBy={titleId} onClose={onClose} className="md:w-[min(560px,calc(100vw-64px))]">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-300 px-4 py-3 dark:border-zinc-700">
        <h2 id={titleId} className="min-w-0 text-base font-[650] [overflow-wrap:anywhere]">{title}</h2>
        <button type="button" className={secondaryButtonCls} onClick={onClose}>Fechar</button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {active.length === 0 ? (
          <EmptyState action={<Link to="/estoque/lancar" className={buttonCls}>Lançar rolos</Link>}>Nenhum rolo ativo no estoque.</EmptyState>
        ) : (
          <>
            {active.length > SEARCH_MIN && (
              <input aria-label="Buscar rolo" type="search" placeholder="Buscar código, tipo, cor ou marca" className={inputCls} value={query} onChange={(e) => setQuery(e.target.value)} />
            )}
            {groups.length === 0 && <EmptyState>Nenhum rolo encontrado.</EmptyState>}
            {groups.map((g) => (
              <section key={g.key} aria-label={g.title} className="space-y-1">
                <h3 className="text-sm font-semibold text-zinc-500">{g.title}</h3>
                <ul className={listCls}>
                  {g.items.map((it) => (
                    <li key={it.view.spool.id}>
                      <button
                        type="button"
                        aria-label={itemLabel(it)}
                        aria-current={it.current || undefined}
                        className="flex min-h-14 w-full flex-wrap items-center gap-3 px-4 py-2 text-left transition-colors duration-150 hover:bg-zinc-900/[0.04] focus-visible:-outline-offset-2 dark:hover:bg-white/[0.05]"
                        onClick={() => onPick(it.view)}
                      >
                        <Swatch color={it.filament?.colorHex ?? '#999999'} />
                        <span className="min-w-0 flex-[1_1_9rem]">
                          <span className="font-medium">{it.view.spool.code}</span>
                          <span className="ml-2 [overflow-wrap:anywhere]">{it.label}</span>
                        </span>
                        <span className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-1">
                          {it.current && <Chip tone="gold">atual</Chip>}
                          {it.loadedAt && !it.current && (
                            <Chip>{printerNames.get(it.loadedAt.printerId) ?? 'Impressora'} · {slotLabel(it.loadedAt.tool, ifsOf(it.loadedAt.printerId))}</Chip>
                          )}
                          {it.empty && <Chip tone="bad">vazio</Chip>}
                          <span className="num whitespace-nowrap font-medium">{formatG(it.view.remainingG)}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </>
        )}
      </div>
      {hasCurrent && (
        <div className="border-t border-zinc-300 p-4 dark:border-zinc-700">
          <button type="button" className={secondaryButtonCls} onClick={onRemove}>Remover rolo deste slot</button>
        </div>
      )}
    </Modal>
  )
}

export function LoadedSpools({ printerId, printerName, ifs, locationId, agents }: { printerId: string; printerName: string; ifs: boolean; locationId: string | null; agents: Agent[] }) {
  const stock = useStock()
  const loads = useLoads()
  const printers = useLiveQuery(() => repo.printers.list(), [])
  const [picking, setPicking] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const tools = ifs ? [0, 1, 2, 3] : [0]
  const printerNames = new Map((printers ?? []).map((p) => [p.id, p.name]))
  const ifsOf = (id: string) => printerCapabilities(agents, id).includes('ifs')

  const rows = stock && loads ? tools.map((tool) => ({ tool, load: loads.find((l) => !l.deleted && l.printerId === printerId && l.tool === tool) })) : []

  async function pick(tool: number, view: SpoolView) {
    const { movedFrom } = await marcar(printerId, tool, view.spool.id)
    const where = movedFrom ? (movedFrom.printerId === printerId ? `; saiu do ${lower(slotLabel(movedFrom.tool, ifs))}` : `; saiu da ${printerNames.get(movedFrom.printerId) ?? 'outra impressora'}`) : ''
    setMessage(`${view.spool.code} marcado no ${lower(slotLabel(tool, ifs))}${where}`)
    setPicking(null)
  }

  return (
    <section aria-label="Rolos carregados" className="space-y-2">
      <SectionTitle>{ifs ? 'Rolos carregados' : 'Rolo carregado'}</SectionTitle>
      {!stock || !loads ? (
        <p className="text-sm text-zinc-500">Carregando…</p>
      ) : (
        <ul className={listCls}>
          {rows.map(({ tool, load }) => {
            const label = slotLabel(tool, ifs)
            const view = load ? stock.views.find((v) => v.spool.id === load.spoolId && v.spool.status !== 'archived') : undefined
            const f = view ? stock.filaments.find((x) => x.id === view.spool.filamentId) : undefined
            const emptySpool = !!view && (view.spool.status === 'empty' || view.remainingG <= 0)
            const low = !!view && !emptySpool && isLowStock(view.remainingG, stock.settings)
            const color = f?.colorHex ?? '#999999'
            const btnLabel = `${load ? 'Trocar rolo do' : 'Marcar rolo no'} ${lower(label)}`
            const btnText = load ? 'Trocar' : 'Marcar'
            return (
              <li key={tool} className={`${rowCls} flex flex-wrap items-center gap-x-3 gap-y-1`}>
                <span className="w-14 shrink-0 text-sm font-semibold text-zinc-500">{label}</span>
                {view ? (
                  <>
                    <Swatch color={color} />
                    <span className="min-w-0 flex-[1_1_9rem] [overflow-wrap:anywhere]">
                      <Link to={`/rolo/${view.spool.id}`} className="font-medium underline-offset-2 hover:underline">{view.spool.code}</Link>
                      <span className="ml-2">{f ? filamentLabel(f) : 'Filamento removido'}</span>
                    </span>
                    {emptySpool && <Chip tone="bad">rolo vazio</Chip>}
                    {low && <Chip tone="bad">acabando</Chip>}
                    <span className="num whitespace-nowrap font-medium">{formatG(view.remainingG)}</span>
                  </>
                ) : load ? (
                  <span className="min-w-0 flex-[1_1_9rem]"><Chip tone="warn">Rolo não está mais no estoque</Chip></span>
                ) : (
                  <>
                    <span aria-hidden className="inline-block size-5 shrink-0 rounded-full border border-dashed border-zinc-400 dark:border-zinc-500" />
                    <span className="min-w-0 flex-[1_1_9rem] text-zinc-500">Nenhum rolo marcado</span>
                  </>
                )}
                <button
                  type="button"
                  aria-label={btnLabel}
                  className={`${emptySpool ? buttonCls : secondaryButtonCls} min-h-11`}
                  onClick={() => setPicking(tool)}
                >
                  {btnText}
                </button>
                {view && (
                  <div className="basis-full pl-[4.25rem]">
                    <WeightBar pct={Math.round(view.pct * 100)} color={color} low={low || emptySpool} label={`Restante ${view.spool.code}`} />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <p role="status" className="sr-only">{message}</p>
      {picking !== null && stock && loads && (
        <Picker
          printerId={printerId}
          printerName={printerName}
          tool={picking}
          ifs={ifs}
          locationId={locationId}
          stock={stock}
          loads={loads}
          printerNames={printerNames}
          ifsOf={ifsOf}
          onPick={(v) => void pick(picking, v)}
          onRemove={() => {
            void remover(printerId, picking)
            setMessage(`Rolo removido do ${lower(slotLabel(picking, ifs))}`)
            setPicking(null)
          }}
          onClose={() => setPicking(null)}
        />
      )}
    </section>
  )
}
