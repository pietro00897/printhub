import { supabase } from '../cloud/supabase'
import type { AiAlert } from '../domain/types'
import { ALERT_STALE_MS } from './alertStale'
import { sendCommand } from './printersClient'

/** Nome único por assinatura (o supabase-js reaproveita o canal de mesmo nome). */
let watchSeq = 0

interface AlertRow {
  id: string
  printer_id: string
  created_at: string
  score: number
  snapshot_path: string | null
  status: AiAlert['status']
  resolved_at: string | null
  resolved_by: AiAlert['resolvedBy']
}

const COLUMNS = 'id, printer_id, created_at, score, snapshot_path, status, resolved_at, resolved_by'

function alertFromRow(r: AlertRow): AiAlert {
  return {
    id: r.id,
    printerId: r.printer_id,
    createdAt: r.created_at,
    score: r.score,
    snapshotPath: r.snapshot_path ?? null,
    status: r.status,
    resolvedAt: r.resolved_at ?? null,
    resolvedBy: r.resolved_by ?? null,
  }
}

/** Últimos alertas da impressora, do mais novo para o mais velho. */
export async function listAlerts(printerId: string, limit = 20): Promise<AiAlert[]> {
  const { data, error } = await supabase
    .from('ai_alerts')
    .select(COLUMNS)
    .eq('printer_id', printerId)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(error.message)
  return ((data ?? []) as AlertRow[]).map(alertFromRow)
}

/** Alertas ainda abertos (e com menos de 2 h: os mais velhos são órfãos) de todas as impressoras. */
export async function listOpenAlerts(): Promise<AiAlert[]> {
  const { data, error } = await supabase
    .from('ai_alerts')
    .select(COLUMNS)
    .eq('status', 'open')
    .gte('created_at', new Date(Date.now() - ALERT_STALE_MS).toISOString())
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return ((data ?? []) as AlertRow[]).map(alertFromRow)
}

/** Realtime em `ai_alerts`: avisa a cada mudança (o chamador recarrega). Devolve o cancelamento. */
export function watchAlerts(cb: () => void): () => void {
  const channel = supabase
    .channel(`ai-alerts-${++watchSeq}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'ai_alerts' }, () => cb())
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}

async function resolveOpen(id: string, status: 'ignored' | 'paused'): Promise<void> {
  const { error } = await supabase
    .from('ai_alerts')
    .update({ status, resolved_by: 'app', resolved_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'open')
  if (error) throw new Error(error.message)
}

/** "Está tudo bem": só muda se o alerta ainda estiver aberto. */
export function ignoreAlert(id: string): Promise<void> {
  return resolveOpen(id, 'ignored')
}

/** Pausa pelo job `pause` da Fase 3 (com o arquivo que o app viu imprimindo) e marca o alerta como pausado. */
export async function pauseFromAlert(alert: AiAlert, fileName?: string | null): Promise<void> {
  await sendCommand(alert.printerId, { action: 'pause', ...(fileName ? { fileName } : {}) })
  await resolveOpen(alert.id, 'paused')
}
