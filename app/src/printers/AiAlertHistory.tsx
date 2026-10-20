import { EmptyState, SectionTitle, listCls, rowCls } from '../ui/layout'
import type { AiAlert, AiAlertStatus } from '../domain/types'
import { AlertPhoto } from './AiAlertBanner'
import { formatAgo } from './format'

const ALERT_STATUS_LABELS: Record<AiAlertStatus, string> = {
  open: 'Aberto',
  ignored: 'Ignorado',
  paused: 'Pausada',
  auto_paused: 'Pausada automaticamente',
  resolved: 'Resolvido',
}

const BY_LABELS = { app: 'no app', ntfy: 'pelo ntfy', agent: 'pelo agente' } as const

export function AiAlertHistory({ alerts, now }: { alerts: AiAlert[]; now: number }) {
  return (
    <section aria-label="Alertas da IA" className="space-y-2">
      <SectionTitle>Alertas da IA</SectionTitle>
      {alerts.length === 0 && <EmptyState>Nenhum alerta.</EmptyState>}
      <ul className={alerts.length === 0 ? 'hidden' : listCls}>
        {alerts.map((a) => (
          <li key={a.id} className={`${rowCls} flex items-center gap-3 py-2 text-sm`}>
            <AlertPhoto path={a.snapshotPath} alt="Miniatura do alerta" className="h-12 w-16 shrink-0 rounded" />
            <div className="min-w-0">
              <div>
                {ALERT_STATUS_LABELS[a.status]}
                {a.resolvedBy ? ` · ${BY_LABELS[a.resolvedBy]}` : ''}
              </div>
              <div className="text-xs text-zinc-500">{formatAgo(a.createdAt, now)} · score {a.score.toFixed(2).replace('.', ',')}</div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
