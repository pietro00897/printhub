import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { isOnline } from '../agents/agentsClient'
import { useAgents } from '../agents/useAgents'
import { repo } from '../db/repo'
import type { Agent, PrinterProfile, PrinterState, PrinterStatus } from '../domain/types'
import { cardLoad, type CardLoad } from './loadView'
import { useLoads } from './loads'
import { useStock } from '../stock/useStock'
import { formatG } from '../stock/format'
import { agentPrinter, printerCapabilities, snapshotUrl } from './printersClient'
import { FinishedPrintsBanner } from './FinishedPrintsBanner'
import { effectiveState } from './effectiveState'
import { formatAgo, formatRemaining, formatTemp } from './format'
import { Chip, EmptyState, PageHeader, Swatch, errorCls, rowLinkCls, surfaceCls } from '../ui/layout'
import { secondaryButtonCls } from '../ui/fields'
import { PRINTERS_CONFIG_PATH } from '../settings/configLinks'
import { NO_AGENT_TEXT, liveUnsupportedBrand, liveUnsupportedText } from './liveSupport'
import { STATE_COLORS, STATE_LABELS } from './stateStyle'
import { agentsUnavailable } from './agentsUnavailable'
import { useAiAlerts } from './useAiAlerts'
import { usePrinterStatus } from './usePrinterStatus'

const RANK: Record<PrinterState, number> = { printing: 0, paused: 1, error: 2, finished: 3, idle: 4, offline: 5 }

function useNow(intervalMs = 5000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}

/** Ordem: ativas primeiro; sem status por último. */
function rankOf(status: PrinterStatus | undefined, now: number): number {
  return status ? RANK[effectiveState(status, now)] : RANK.offline + 1
}

function Snapshot({ status }: { status: PrinterStatus }) {
  const path = status.snapshotPath
  const version = status.updatedAt
  const [shown, setShown] = useState<{ path: string; url: string } | null>(null)
  useEffect(() => {
    if (!path) return
    let active = true
    snapshotUrl(path)
      .then((url) => { if (active) setShown({ path, url }) })
      .catch(() => { if (active) setShown(null) })
    return () => { active = false }
  }, [path, version])
  if (!path || shown?.path !== path) return null
  const src = `${shown.url}${shown.url.includes('?') ? '&' : '?'}v=${encodeURIComponent(version)}`
  return <img src={src} alt="Última foto da impressora" className="aspect-video w-full rounded-lg bg-zinc-100 object-cover dark:bg-zinc-800" />
}

function LoadLine({ load }: { load: CardLoad }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-zinc-700 dark:text-zinc-300" data-testid="card-load">
      {load.kind === 'single' ? (
        <>
          <Swatch color={load.color} size={16} />
          <span className="min-w-0 truncate">{load.code} · {load.filamentName} · {formatG(load.remainingG)}</span>
        </>
      ) : (
        <>
          <span className="flex gap-1" aria-hidden>
            {load.slots.map((c, i) => c
              ? <Swatch key={i} color={c} size={16} />
              : <span key={i} className="inline-block size-4 rounded-full border border-dashed border-zinc-400 dark:border-zinc-500" />)}
          </span>
          <span>{load.count} de 4 slots</span>
        </>
      )}
      {load.alert && <Chip tone="bad">rolo acabando</Chip>}
    </div>
  )
}

function PrinterCard({ printer, status, agents, unavailable, now, locationName, alert, load }: { printer: PrinterProfile; status: PrinterStatus | undefined; agents: Agent[]; unavailable: string | null; now: number; locationName: string | null; alert: boolean; load: CardLoad | null }) {
  const listed = !!agentPrinter(agents, printer.id)
  const state: PrinterState = effectiveState(status, now)
  const dim = state === 'offline'
  if (!status && !listed) {
    // Sem agente (ou lista de agentes indisponível): o cartão inteiro abre a tela da impressora.
    const brand = liveUnsupportedBrand(printer.name)
    return (
      <li className={surfaceCls} data-testid="printer-card">
        <Link to={`/impressora/${printer.id}`} className={`${rowLinkCls} space-y-1 p-4`}>
          <span className="block truncate font-[650]">{printer.name}</span>
          {unavailable ? (
            <span className="block text-sm text-zinc-500">{unavailable}</span>
          ) : brand ? (
            <span className="block text-sm text-zinc-500">{liveUnsupportedText(brand)}</span>
          ) : (
            <>
              <span className="block text-sm text-zinc-500">Sem agente configurado</span>
              <span className="block text-sm text-zinc-500">{NO_AGENT_TEXT}</span>
            </>
          )}
        </Link>
      </li>
    )
  }
  const pct = status ? Math.round(status.progress * 100) : 0
  const anyOnline = agents.some((a) => !a.paused && isOnline(a, now) && (a.printers ?? []).some((p) => p.printerId === printer.id))
  return (
    <li className={`space-y-2 p-4 ${surfaceCls} ${dim ? 'opacity-60' : ''} ${alert ? 'border-red-500 dark:border-red-500' : ''}`} data-testid="printer-card">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <Link to={`/impressora/${printer.id}`} className="block truncate font-[650] underline-offset-2 hover:underline">{printer.name}</Link>
          {locationName && <div className="truncate text-xs text-zinc-500">{locationName}</div>}
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${STATE_COLORS[state]}`}>{STATE_LABELS[state]}</span>
      </div>
      {alert && <Chip tone="bad">Possível falha</Chip>}
      {!status && <p className="text-sm text-zinc-500">{anyOnline ? 'Aguardando status…' : 'Agente offline'}</p>}
      {status && (
        <>
          <Snapshot status={status} />
          {status.fileName && <div className="truncate text-sm">{status.fileName}</div>}
          {(state === 'printing' || state === 'paused') && (
            <div className="space-y-1">
              <div
                role="progressbar"
                aria-label={`Progresso de ${printer.name}`}
                aria-valuenow={pct}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700"
              >
                <div className="h-full rounded-full bg-orange-600 dark:bg-orange-300" style={{ width: `${pct}%` }} />
              </div>
              <div className="num flex justify-between text-sm text-zinc-500">
                <span>{pct}%</span>
                <span>Restam {formatRemaining(status.remainingS)}</span>
              </div>
            </div>
          )}
          <div className="num flex flex-wrap gap-x-4 text-sm text-zinc-700 dark:text-zinc-300">
            <span>Bico {formatTemp(status.nozzle, status.nozzleTarget)}</span>
            <span>Mesa {formatTemp(status.bed, status.bedTarget)}</span>
          </div>
          {load && <LoadLine load={load} />}
          {status.message && state === 'error' && <p className={errorCls}>{status.message}</p>}
          <div className="text-xs text-zinc-500">{formatAgo(status.updatedAt, now)}</div>
        </>
      )}
    </li>
  )
}

export function PrintersScreen() {
  const printers = useLiveQuery(() => repo.printers.list(), [])
  const locations = useLiveQuery(() => repo.locations.list(), [])
  const agentsState = useAgents()
  const { agents, error: agentsError } = agentsState
  const unavailable = agentsUnavailable(agentsState)
  const { statuses, error } = usePrinterStatus()
  const now = useNow()
  const { open: openAlerts } = useAiAlerts()
  const stock = useStock()
  const loads = useLoads()

  if (!printers || !locations) return <p>Carregando…</p>

  const locationName = (printer: PrinterProfile): string | null => {
    const a = agents.find((x) => (x.printers ?? []).some((p) => p.printerId === printer.id))
    return locations.find((l) => l.id === a?.locationId)?.name ?? null
  }
  const sorted = [...printers].sort(
    (a, b) => rankOf(statuses.get(a.id), now) - rankOf(statuses.get(b.id), now) || a.name.localeCompare(b.name),
  )

  return (
    <div className="space-y-4">
      <PageHeader title="Impressoras" action={<Link to={PRINTERS_CONFIG_PATH} className={secondaryButtonCls}>Adicionar ou editar impressoras</Link>} />
      <FinishedPrintsBanner />
      {agentsError && <p role="alert" className={errorCls}>{agentsError}</p>}
      {error && !agentsError && <p role="alert" className={errorCls}>{error}</p>}
      {printers.length === 0 && <EmptyState>Nenhuma impressora cadastrada.</EmptyState>}
      <ul className="grid gap-3 md:grid-cols-2">
        {sorted.map((p) => (
          <PrinterCard key={p.id} printer={p} status={statuses.get(p.id)} agents={agents} unavailable={unavailable} now={now} locationName={locationName(p)} alert={openAlerts.some((a) => a.printerId === p.id)}
            load={stock && loads ? cardLoad({ printerId: p.id, ifs: printerCapabilities(agents, p.id).includes('ifs'), loads, views: stock.views, filaments: stock.filaments, settings: stock.settings }) : null} />
        ))}
      </ul>
    </div>
  )
}
