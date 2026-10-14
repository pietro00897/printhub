import { supabase } from '../cloud/supabase'
import type { Job, JobStatus, MarketPayload, SlicePayload } from '../domain/types'

export const MAX_FILE_BYTES = 50 * 1024 * 1024
export const POLL_MS = 5000
const TERMINAL: JobStatus[] = ['done', 'failed', 'cancelled']

export const isTerminal = (status: JobStatus) => TERMINAL.includes(status)

interface JobRow {
  id: string
  kind: Job['kind']
  status: JobStatus
  requires: string
  payload: Job['payload']
  result: Job['result']
  error: string | null
  agent_id: string | null
  attempts: number
  created_at: string
  claimed_at: string | null
  heartbeat_at: string | null
  finished_at: string | null
}

function fromRow(r: JobRow): Job {
  return {
    id: r.id,
    kind: r.kind,
    status: r.status,
    requires: r.requires,
    payload: r.payload,
    result: r.result ?? null,
    error: r.error ?? null,
    agentId: r.agent_id ?? null,
    attempts: r.attempts ?? 0,
    createdAt: r.created_at,
    claimedAt: r.claimed_at ?? null,
    heartbeatAt: r.heartbeat_at ?? null,
    finishedAt: r.finished_at ?? null,
  }
}

async function insertJob(row: { id?: string; kind: Job['kind']; requires: string; payload: Job['payload'] }): Promise<Job> {
  const { data, error } = await supabase.from('jobs').insert(row).select().single()
  if (error) throw new Error(error.message)
  return fromRow(data as JobRow)
}

export async function createSliceJob(file: File, payload: Omit<SlicePayload, 'inputPath' | 'fileName'>): Promise<Job> {
  if (file.size > MAX_FILE_BYTES) throw new Error('Arquivo grande demais para fatiar pela nuvem (máx. 50 MB)')
  const { data: auth } = await supabase.auth.getSession()
  const uid = auth.session?.user.id
  if (!uid) throw new Error('Sem sessão ativa')
  const id = crypto.randomUUID()
  const inputPath = `${uid}/${id}/${file.name}`
  const { error: upError } = await supabase.storage.from('job-files').upload(inputPath, file, { upsert: true })
  if (upError) throw new Error(upError.message)
  return insertJob({ id, kind: 'slice', requires: `slice:${payload.slicer}`, payload: { ...payload, inputPath, fileName: file.name } })
}

export function createMarketJob(source: MarketPayload['source'], keywords: string): Promise<Job> {
  return insertJob({ kind: 'market', requires: `market:${source}`, payload: { source, keywords } })
}

export async function cancelJob(id: string): Promise<void> {
  const { error } = await supabase
    .from('jobs')
    .update({ status: 'cancelled', finished_at: new Date().toISOString() })
    .eq('id', id)
    .in('status', ['queued', 'running'])
  if (error) throw new Error(error.message)
}

export async function getJob(id: string): Promise<Job | null> {
  const { data, error } = await supabase.from('jobs').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  return data ? fromRow(data as JobRow) : null
}

/** Realtime filtrado por id + polling de reserva (5 s). Devolve o cancelamento da assinatura. */
export function watchJob(id: string, cb: (job: Job) => void): () => void {
  let stopped = false
  let timer: ReturnType<typeof setInterval> | undefined
  const stopPolling = () => {
    if (timer) clearInterval(timer)
    timer = undefined
  }
  const emit = (job: Job) => {
    if (stopped) return
    cb(job)
    if (isTerminal(job.status)) stopPolling()
  }
  const channel = supabase
    .channel(`job-${id}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'jobs', filter: `id=eq.${id}` }, (payload) => {
      if (payload.new && 'id' in payload.new) emit(fromRow(payload.new as JobRow))
    })
    .subscribe()
  timer = setInterval(() => {
    void getJob(id).then((job) => { if (job) emit(job) }).catch(() => {})
  }, POLL_MS)
  return () => {
    stopped = true
    stopPolling()
    void supabase.removeChannel(channel)
  }
}

export async function downloadUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from('job-files').createSignedUrl(path, 600)
  if (error || !data) throw new Error(error?.message ?? 'Não consegui gerar o link')
  return data.signedUrl
}
