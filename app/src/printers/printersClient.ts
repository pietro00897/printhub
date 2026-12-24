import { insertJob } from '../agents/jobsClient'
import { cloudError } from '../cloud/friendlyError'
import { supabase } from '../cloud/supabase'
import type { Agent, AgentPrinter, PrintHistory, PrinterCommand, PrinterStatus } from '../domain/types'

export const SNAPSHOT_TTL_S = 300
const SNAPSHOT_MARGIN_MS = 10_000

/** Nome único por assinatura: o supabase-js reaproveita o canal de mesmo nome e quebraria o segundo `.on()`. */
let watchSeq = 0

interface StatusRow {
  printer_id: string
  agent_id: string | null
  state: PrinterStatus['state']
  progress: number
  file_name: string | null
  elapsed_s: number | null
  remaining_s: number | null
  nozzle: number | null
  nozzle_target: number | null
  bed: number | null
  bed_target: number | null
  light: boolean | null
  message: string | null
  snapshot_path: string | null
  ai_state: PrinterStatus['aiState'] | null
  ai_score: number | null
  updated_at: string
}

interface HistoryRow {
  id: string
  printer_id: string
  file_name: string
  started_at: string
  finished_at: string
  result: PrintHistory['result']
  grams: PrintHistory['grams']
  project_id: string | null
  part_id: string | null
  deducted: boolean
  progress?: number | null
  external_id?: string | null
}

function statusFromRow(r: StatusRow): PrinterStatus {
  return {
    printerId: r.printer_id,
    agentId: r.agent_id ?? null,
    state: r.state,
    progress: r.progress ?? 0,
    fileName: r.file_name ?? null,
    elapsedS: r.elapsed_s ?? null,
    remainingS: r.remaining_s ?? null,
    nozzle: r.nozzle ?? null,
    nozzleTarget: r.nozzle_target ?? null,
    bed: r.bed ?? null,
    bedTarget: r.bed_target ?? null,
    light: r.light ?? null,
    message: r.message ?? null,
    snapshotPath: r.snapshot_path ?? null,
    aiState: r.ai_state ?? 'off',
    aiScore: r.ai_score ?? null,
    updatedAt: r.updated_at,
  }
}

function historyFromRow(r: HistoryRow): PrintHistory {
  return {
    id: r.id,
    printerId: r.printer_id,
    fileName: r.file_name,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    result: r.result,
    grams: r.grams ?? null,
    projectId: r.project_id ?? null,
    partId: r.part_id ?? null,
    deducted: r.deducted,
    progress: r.progress ?? null,
    externalId: r.external_id ?? null,
  }
}

export async function listStatus(): Promise<PrinterStatus[]> {
  const { data, error } = await supabase.from('printer_status').select('*')
  if (error) throw cloudError(error)
  return ((data ?? []) as StatusRow[]).map(statusFromRow)
}

/** Realtime na tabela; cada mudança chega como o status já convertido. Devolve o cancelamento. */
export function watchStatus(cb: (status: PrinterStatus) => void): () => void {
  const channel = supabase
    .channel(`printer-status-${++watchSeq}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'printer_status' }, (payload) => {
      if (payload.new && 'printer_id' in payload.new) cb(statusFromRow(payload.new as StatusRow))
    })
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}

export async function listHistory(printerId: string, limit = 20): Promise<PrintHistory[]> {
  const { data, error } = await supabase
    .from('print_history')
    .select('*')
    .eq('printer_id', printerId)
    .order('finished_at', { ascending: false })
    .limit(limit)
  if (error) throw cloudError(error)
  return ((data ?? []) as HistoryRow[]).map(historyFromRow)
}

const snapshotCache = new Map<string, { url: string; expiresAt: number }>()

/** Signed URL de 5 min do `cams`, reaproveitada até expirar. */
export async function snapshotUrl(path: string, now: number = Date.now()): Promise<string> {
  const hit = snapshotCache.get(path)
  if (hit && hit.expiresAt > now) return hit.url
  const { data, error } = await supabase.storage.from('cams').createSignedUrl(path, SNAPSHOT_TTL_S)
  if (error || !data) throw cloudError(error, 'Não consegui gerar o link da foto')
  snapshotCache.set(path, { url: data.signedUrl, expiresAt: now + SNAPSHOT_TTL_S * 1000 - SNAPSHOT_MARGIN_MS })
  return data.signedUrl
}

export function clearSnapshotCache(): void {
  snapshotCache.clear()
}

/** Cria o job `printer` e devolve o id (acompanhe com `useJob`). */
export async function sendCommand(printerId: string, command: PrinterCommand): Promise<string> {
  const job = await insertJob({ kind: 'printer', requires: `printer:${printerId}`, payload: { ...command, printerId } })
  return job.id
}

/** Primeira listagem da impressora entre os agentes (não pausados primeiro). */
export function agentPrinter(agents: Agent[], printerId: string): AgentPrinter | undefined {
  const sorted = [...agents].sort((a, b) => Number(a.paused) - Number(b.paused))
  for (const a of sorted) {
    const p = (a.printers ?? []).find((x) => x.printerId === printerId)
    if (p) return p
  }
  return undefined
}

export function printerCapabilities(agents: Agent[], printerId: string): AgentPrinter['capabilities'] {
  return agentPrinter(agents, printerId)?.capabilities ?? []
}

/** `print_history` concluídos (ou cancelados/interrompidos com progresso conhecido) que ainda não passaram pela baixa de filamento. */
export async function listPendingDeductions(): Promise<PrintHistory[]> {
  const { data, error } = await supabase
    .from('print_history')
    .select('*')
    .eq('deducted', false)
    .or('result.eq.completed,progress.not.is.null')
    .order('finished_at', { ascending: false })
  if (error) throw cloudError(error)
  return ((data ?? []) as HistoryRow[]).map(historyFromRow)
}

/** Realtime em `print_history`: avisa a cada mudança (o chamador recarrega a lista). */
export function watchHistory(cb: () => void): () => void {
  const channel = supabase
    .channel(`print-history-${++watchSeq}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'print_history' }, () => cb())
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}

export async function markDeducted(historyId: string): Promise<void> {
  const { error } = await supabase.from('print_history').update({ deducted: true }).eq('id', historyId)
  if (error) throw cloudError(error)
}
