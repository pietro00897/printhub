import { cloudError } from '../cloud/friendlyError'
import { supabase } from '../cloud/supabase'
import type { Job, JobStatus, MarketPayload, SliceInput, SlicePayload } from '../domain/types'

export const MAX_FILE_BYTES = 50 * 1024 * 1024
export const MAX_SET_BYTES = 150 * 1024 * 1024
export const POLL_MS = 5000
const TERMINAL: JobStatus[] = ['done', 'failed', 'cancelled']

/** Extensão segura para a chave do storage (só [a-z0-9]); o nome real vai em `payload.fileName`. */
export function storageExt(name: string): string {
  const dot = name.lastIndexOf('.')
  const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : ''
  return ext.slice(0, 10) || 'bin'
}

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

export async function insertJob(row: { id?: string; kind: Job['kind']; requires: string; payload: Job['payload'] }): Promise<Job> {
  const { data, error } = await supabase.from('jobs').insert(row).select().single()
  if (error) throw cloudError(error)
  return fromRow(data as JobRow)
}

/** Sobe o arquivo para `job-files/<uid>/<id>/input.<ext>`; devolve o id e o caminho. */
export async function uploadJobFile(file: Blob & { name?: string }, name: string = file.name ?? 'arquivo'): Promise<{ id: string; path: string }> {
  const { data: auth } = await supabase.auth.getSession()
  const uid = auth.session?.user.id
  if (!uid) throw new Error('Sem sessão ativa')
  const id = crypto.randomUUID()
  const path = `${uid}/${id}/input.${storageExt(name)}`
  const { error } = await supabase.storage.from('job-files').upload(path, file, { upsert: true })
  if (error) throw cloudError(error)
  return { id, path }
}

export async function createSliceJob(file: File, payload: Omit<SlicePayload, 'inputPath' | 'fileName'>): Promise<Job> {
  if (file.size > MAX_FILE_BYTES) throw new Error('Arquivo grande demais para fatiar pela nuvem (máx. 50 MB)')
  const { id, path: inputPath } = await uploadJobFile(file)
  return insertJob({ id, kind: 'slice', requires: `slice:${payload.slicer}`, payload: { ...payload, inputPath, fileName: file.name } })
}

/** Trabalho da mesa: vários arquivos num único fatiamento (`slice-multi:<slicer>`). */
export async function createSliceSetJob(
  parts: { file: File; copies: number }[],
  payload: Omit<SlicePayload, 'inputPath' | 'fileName' | 'inputs'>,
): Promise<Job> {
  if (!parts.length) throw new Error('Nenhuma peça para fatiar')
  for (const p of parts) {
    if (p.file.size > MAX_FILE_BYTES) throw new Error(`O arquivo ${p.file.name} é grande demais para fatiar pela nuvem (máx. 50 MB por arquivo)`)
  }
  if (parts.reduce((sum, p) => sum + p.file.size, 0) > MAX_SET_BYTES) throw new Error('Os arquivos somam mais de 150 MB; não dá para fatiar a mesa pela nuvem')
  const { data: auth } = await supabase.auth.getSession()
  const uid = auth.session?.user.id
  if (!uid) throw new Error('Sem sessão ativa')
  const id = crypto.randomUUID()
  const inputs: SliceInput[] = []
  for (const [n, p] of parts.entries()) {
    const path = `${uid}/${id}/input-${n}.${storageExt(p.file.name)}`
    const { error } = await supabase.storage.from('job-files').upload(path, p.file, { upsert: true })
    if (error) throw cloudError(error)
    inputs.push({ path, fileName: p.file.name, copies: p.copies })
  }
  return insertJob({
    id,
    kind: 'slice',
    requires: `slice-multi:${payload.slicer}`,
    payload: { ...payload, inputs, inputPath: inputs[0].path, fileName: inputs[0].fileName },
  })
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
  if (error) throw cloudError(error)
}

export async function getJob(id: string): Promise<Job | null> {
  const { data, error } = await supabase.from('jobs').select('*').eq('id', id).maybeSingle()
  if (error) throw cloudError(error)
  return data ? fromRow(data as JobRow) : null
}

/** Realtime filtrado por id + polling de reserva (5 s). Devolve o cancelamento da assinatura. */
export function watchJob(id: string, cb: (job: Job) => void): () => void {
  let stopped = false
  let terminal = false
  let timer: ReturnType<typeof setInterval> | undefined
  const stopPolling = () => {
    if (timer) clearInterval(timer)
    timer = undefined
  }
  const emit = (job: Job) => {
    // Depois do estado final nada mais é emitido: um poll atrasado não pode "ressuscitar" o job.
    if (stopped || terminal) return
    if (isTerminal(job.status)) {
      terminal = true
      stopPolling()
    }
    cb(job)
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
  if (error || !data) throw cloudError(error, 'Não consegui gerar o link')
  return data.signedUrl
}
