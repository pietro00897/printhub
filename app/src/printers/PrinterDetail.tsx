import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAgents } from '../agents/useAgents'
import { repo } from '../db/repo'
import { DEFAULT_PRINTER_AI } from '../domain/types'
import { AiAlertBanner } from './AiAlertBanner'
import { AiAlertHistory } from './AiAlertHistory'
import { AiBadge } from './AiBadge'
import { CameraView } from './CameraView'
import { LoadedSpools } from './LoadedSpools'
import { effectiveState } from './effectiveState'
import { formatAgo, formatRemaining, formatTemp } from './format'
import { PrinterControls } from './PrinterControls'
import { agentPrinter, printerCapabilities } from './printersClient'
import { ChevronLeftIcon } from '../ui/icons'
import { EmptyState, SectionTitle, errorCls, h1Cls, listCls, rowCls } from '../ui/layout'
import { STATE_COLORS, STATE_LABELS } from './stateStyle'
import { useAiAlerts } from './useAiAlerts'
import { usePrintHistory } from './usePrintHistory'
import { usePrinterStatus } from './usePrinterStatus'
import { agentsUnavailable } from './agentsUnavailable'
import { NO_AGENT_TEXT, liveUnsupportedBrand, liveUnsupportedText } from './liveSupport'
import { printerEditPath } from '../settings/configLinks'
import { secondaryButtonCls } from '../ui/fields'

const RESULT_LABELS = { completed: 'Concluída', cancelled: 'Cancelada', error: 'Erro' } as const

function formatDuration(startIso: string, endIso: string): string {
  const s = Math.max(0, (new Date(endIso).getTime() - new Date(startIso).getTime()) / 1000)
  return formatRemaining(s)
}

function useNow(intervalMs = 5000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}

function NoStatus({ waiting, unavailable, printerName }: { waiting: boolean; unavailable: string | null; printerName: string }) {
  if (waiting) return <p className="text-sm text-zinc-500">Aguardando status…</p>
  if (unavailable) return <p className="text-sm text-zinc-500">{unavailable}</p>
  const brand = liveUnsupportedBrand(printerName)
  if (brand) return <p className="text-sm text-zinc-500">{liveUnsupportedText(brand)}</p>
  return (
    <>
      <p className="text-sm text-zinc-500">Sem agente configurado</p>
      <p className="text-sm text-zinc-500">{NO_AGENT_TEXT}</p>
    </>
  )
}

export function PrinterDetail() {
  const { id } = useParams<{ id: string }>()
  const now = useNow()
  const printer = useLiveQuery(async () => (id ? ((await repo.printers.list()).find((p) => p.id === id) ?? null) : null), [id])
  const agentsState = useAgents()
  const { agents } = agentsState
  const { statuses } = usePrinterStatus()
  const { history } = usePrintHistory(id, 20)
  const { alerts, open: openAlerts } = useAiAlerts(id)
  if (printer === undefined) return <p>Carregando…</p>
  if (!printer || !id) {
    return (
      <div className="space-y-2">
        <p>Impressora não encontrada.</p>
        <Link to="/impressoras" className="text-orange-700 dark:text-orange-300 underline">Voltar</Link>
      </div>
    )
  }
  const status = statuses.get(id)
  const ap = agentPrinter(agents, id)
  const state = effectiveState(status, now)
  const caps = printerCapabilities(agents, id)

  return (
    <div className="space-y-5">
      <Link to="/impressoras" className="text-sm text-orange-700 dark:text-orange-300 underline inline-flex items-center gap-1"><ChevronLeftIcon size={16} />Impressoras</Link>
      <header className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h1 className={`min-w-0 truncate ${h1Cls}`}>{printer.name}</h1>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${STATE_COLORS[state]}`}>{STATE_LABELS[state]}</span>
        </div>
        <AiBadge state={status?.aiState} score={status?.aiScore ?? null} />
        {status ? (
          <>
            {status.fileName && <div className="truncate text-sm">{status.fileName}</div>}
            {(state === 'printing' || state === 'paused') && (
              <div className="num text-sm text-zinc-500">{Math.round(status.progress * 100)}% · Restam {formatRemaining(status.remainingS)}</div>
            )}
            <div className="num flex flex-wrap gap-x-4 text-sm text-zinc-700 dark:text-zinc-300">
              <span>Bico {formatTemp(status.nozzle, status.nozzleTarget)}</span>
              <span>Mesa {formatTemp(status.bed, status.bedTarget)}</span>
            </div>
            {status.message && state === 'error' && <p className={errorCls}>{status.message}</p>}
            <div className="text-xs text-zinc-500">{formatAgo(status.updatedAt, now)}</div>
          </>
        ) : (
          <NoStatus waiting={!!ap} unavailable={agentsUnavailable(agentsState)} printerName={printer.name} />
        )}
        <Link to={printerEditPath(id)} className={`${secondaryButtonCls} mt-2`}>Editar custos e nome</Link>
      </header>

      <LoadedSpools
        printerId={id}
        printerName={printer.name}
        ifs={caps.includes('ifs')}
        locationId={agents.find((a) => (a.printers ?? []).some((p) => p.printerId === id))?.locationId ?? null}
        agents={agents}
      />

      {openAlerts[0] && (
        <AiAlertBanner alert={openAlerts[0]} status={status} state={state} autoPauseMin={(printer.ai ?? DEFAULT_PRINTER_AI).autoPauseMin} />
      )}

      {ap && (
        <>
          {(caps.includes('camera') || ap.cameraStreamUrl) && (
            <CameraView
              printerId={id}
              lanUrl={ap.cameraStreamUrl}
              snapshotPath={status?.snapshotPath ?? null}
              snapshotVersion={status?.updatedAt}
            />
          )}
          <PrinterControls printerId={id} status={status} capabilities={caps} now={now} />
        </>
      )}

      <AiAlertHistory alerts={alerts} now={now} />

      <section aria-label="Histórico" className="space-y-2">
        <SectionTitle>Histórico</SectionTitle>
        {history.length === 0 && <EmptyState>Nenhuma impressão registrada.</EmptyState>}
        <ul className={history.length === 0 ? 'hidden' : listCls}>
          {history.map((h) => (
            <li key={h.id} className={`${rowCls} flex flex-wrap justify-between gap-x-3 py-2 text-sm`}>
              <span className="min-w-0 truncate">{h.fileName}</span>
              <span className="num text-zinc-500">
                {RESULT_LABELS[h.result]} · {formatDuration(h.startedAt, h.finishedAt)}
                {h.grams && h.grams.length > 0 ? ` · ${Math.round(h.grams.reduce((a, g) => a + g.grams, 0))} g` : ''}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
