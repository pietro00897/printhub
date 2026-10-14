import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { isOnline } from '../agents/agentsClient'
import { useAgents } from '../agents/useAgents'
import { repo } from '../db/repo'
import type { Agent, PrinterProfile, PrinterState, PrinterStatus } from '../domain/types'
import { agentPrinter, snapshotUrl } from './printersClient'
import { formatAgo, formatRemaining, formatTemp } from './format'
import { usePrinterStatus } from './usePrinterStatus'

const STATE_LABELS: Record<PrinterState, string> = {
  offline: 'Offline',
  idle: 'Ociosa',
  printing: 'Imprimindo',
  paused: 'Pausada',
  finished: 'Terminou',
  error: 'Erro',
}

const STATE_COLORS: Record<PrinterState, string> = {
  offline: 'bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400',
  idle: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  printing: 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300',
  paused: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  finished: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300',
  error: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300',
}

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
function rankOf(status: PrinterStatus | undefined): number {
  return status ? RANK[status.state] : RANK.offline + 1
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

function PrinterCard({ printer, status, agents, now, locationName }: { printer: PrinterProfile; status: PrinterStatus | undefined; agents: Agent[]; now: number; locationName: string | null }) {
  const listed = !!agentPrinter(agents, printer.id)
  const dim = !status ? true : status.state === 'offline'
  if (!status && !listed) {
    return (
      <li className="space-y-1 rounded-lg bg-white p-3 opacity-60 shadow-sm dark:bg-zinc-900" data-testid="printer-card">
        <div className="truncate font-medium">{printer.name}</div>
        <p className="text-sm text-zinc-500">Sem agente configurado</p>
      </li>
    )
  }
  const pct = status ? Math.round(status.progress * 100) : 0
  const state: PrinterState = status?.state ?? 'offline'
  const anyOnline = agents.some((a) => !a.paused && isOnline(a, now) && (a.printers ?? []).some((p) => p.printerId === printer.id))
  return (
    <li className={`space-y-2 rounded-lg bg-white p-3 shadow-sm dark:bg-zinc-900 ${dim ? 'opacity-60' : ''}`} data-testid="printer-card">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-medium">{printer.name}</div>
          {locationName && <div className="truncate text-xs text-zinc-500">{locationName}</div>}
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${STATE_COLORS[state]}`}>{STATE_LABELS[state]}</span>
      </div>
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
                className="h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800"
              >
                <div className="h-full bg-orange-600" style={{ width: `${pct}%` }} />
              </div>
              <div className="flex justify-between text-sm text-zinc-500">
                <span>{pct}%</span>
                <span>Restam {formatRemaining(status.remainingS)}</span>
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-x-4 text-sm text-zinc-600 dark:text-zinc-300">
            <span>Bico {formatTemp(status.nozzle, status.nozzleTarget)}</span>
            <span>Mesa {formatTemp(status.bed, status.bedTarget)}</span>
          </div>
          {status.message && state === 'error' && <p className="text-sm text-red-600">{status.message}</p>}
          <div className="text-xs text-zinc-500">{formatAgo(status.updatedAt, now)}</div>
        </>
      )}
    </li>
  )
}

export function PrintersScreen() {
  const printers = useLiveQuery(() => repo.printers.list(), [])
  const locations = useLiveQuery(() => repo.locations.list(), [])
  const { agents } = useAgents()
  const { statuses, error } = usePrinterStatus()
  const now = useNow()

  if (!printers || !locations) return <p>Carregando…</p>

  const locationName = (printer: PrinterProfile): string | null => {
    const a = agents.find((x) => (x.printers ?? []).some((p) => p.printerId === printer.id))
    return locations.find((l) => l.id === a?.locationId)?.name ?? null
  }
  const sorted = [...printers].sort(
    (a, b) => rankOf(statuses.get(a.id)) - rankOf(statuses.get(b.id)) || a.name.localeCompare(b.name),
  )

  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Impressoras</h1>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {printers.length === 0 && <p className="text-zinc-500">Nenhuma impressora cadastrada.</p>}
      <ul className="space-y-2">
        {sorted.map((p) => (
          <PrinterCard key={p.id} printer={p} status={statuses.get(p.id)} agents={agents} now={now} locationName={locationName(p)} />
        ))}
      </ul>
    </div>
  )
}
