import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js'
import type { AgentConfig, CatalogSource } from './config'
import type { SessionStorage } from './session'

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'

export interface JobRow {
  id: string
  owner_id: string
  kind: 'slice' | 'market' | 'printer' | 'notify'
  status: JobStatus
  requires: string
  payload: Record<string, unknown>
  result: unknown
  error: string | null
  agent_id: string | null
  attempts: number
  created_at: string
  /** Hora do servidor em que o job foi pego (null fora de um claim). */
  claimed_at?: string | null
}

export interface AgentInfo {
  platform: string
  version: string
  capabilities: string[]
  presets: Record<string, unknown>
  /** Impressoras configuradas, sem segredos: `[{ printerId, driver, capabilities, cameraStreamUrl }]`. */
  printers?: unknown[]
}

export interface IdFs {
  readFile(path: string): Promise<string>
  writeFile(path: string, data: string): Promise<void>
  mkdir(path: string): Promise<void>
}

export interface CloudDeps {
  client?: SupabaseClient
  /** Caminho do arquivo `agent-id` (padrão: ao lado do `session.json`). */
  agentIdPath?: string
  fs?: IdFs
  randomUUID?: () => string
  now?: () => Date
}

export interface PrinterStatusRow {
  printer_id: string
  state: string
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
  snapshot_path?: string
  ai_state?: 'off' | 'warming' | 'watching' | 'alert' | 'error'
  ai_score?: number | null
}

export type AlertStatus = 'open' | 'ignored' | 'paused' | 'auto_paused' | 'resolved'

export interface AlertInsert {
  id: string
  printer_id: string
  score: number
  snapshot_path: string | null
  /** Arquivo em impressão quando o alerta abriu (o ntfy manda no job de pausa). */
  file_name: string | null
  /** SHA-256 (hex) do token de ação; o token em si nunca sai do agente a não ser no ntfy. */
  action_token_hash: string
}

export interface AlertPatch {
  status: AlertStatus
  resolved_by?: 'app' | 'ntfy' | 'agent'
}

export interface PrintHistoryRow {
  printer_id: string
  file_name: string
  started_at: string
  finished_at: string
  result: 'completed' | 'cancelled' | 'error'
  grams: Array<{ tool: number; grams: number }> | null
  project_id: string | null
  part_id: string | null
  /** Id do trabalho na impressora (Moonraker job_id); único por dono e impressora. */
  external_id?: string | null
  /** Quanto foi impresso (0 a 1) quando o fim não foi concluída; null sem fim confiável. */
  progress?: number | null
}

export interface SlicedFileInsert {
  source: CatalogSource
  file_name: string
  project_name: string | null
  storage_path: string
  thumb_path: string | null
  materials: unknown[]
  hours: number | null
  printer_model: string | null
  ifs_slots: unknown[] | null
  warnings: string[]
  sha256: string
  size_bytes: number
}

export interface Cloud {
  login(email: string, password: string): Promise<void>
  isLoggedIn(): Promise<boolean>
  upsertAgent(info: AgentInfo): Promise<string>
  /** Id do usuário logado (dono dos canais Realtime `printer:<uid>:<printerId>`). */
  userId(): Promise<string>
  /** Atualiza só `agents.printers` (ex.: a URL da câmera só aparece depois do primeiro status). */
  updateAgentPrinters(printers: unknown[]): Promise<void>
  /** Pastas vigiadas pedidas pelo app (`agents.watch_folders`). `null` = padrão do agente. Erro lança (não confundir com null). */
  fetchWatchFolders(): Promise<{ watchFolders: unknown | null; updatedAt: string | null }>
  /**
   * Publica o que o agente aplicou (`watch_folders_active`) e quando (`watch_folders_applied_at`).
   * `seenUpdatedAt`: o `watch_folders_updated_at` lido; applied_at nunca fica antes dele, para o relógio
   * adiantado do celular não deixar o app em "Aguardando o agente" para sempre.
   */
  publishWatchFoldersActive(active: unknown[], seenUpdatedAt?: string | null): Promise<void>
  /** Atualiza `last_seen` e devolve se o agente foi pausado pelo app. */
  presence(): Promise<{ paused: boolean }>
  claim(caps: string[]): Promise<JobRow | null>
  /** Devolve o status do job, ou `lost` se ele já não pertence a este agente (reenfileirado, por exemplo). */
  heartbeat(jobId: string): Promise<JobStatus | 'lost'>
  finish(jobId: string, result: unknown): Promise<void>
  fail(jobId: string, error: string): Promise<void>
  /** Devolve um job em execução para a fila (usado ao encerrar o agente). */
  release(jobId: string): Promise<void>
  requeueStale(): Promise<number>
  download(path: string): Promise<Buffer>
  upload(path: string, data: Buffer | Uint8Array, contentType: string): Promise<void>
  removeFiles(paths: string[]): Promise<void>
  listOldOutputs(days: number): Promise<string[]>
  onJobInserted(cb: (job: JobRow) => void, channelName?: string): { unsubscribe(): void }
  /** Upsert do status da impressora, sempre com o `agent_id` deste agente. */
  upsertPrinterStatus(row: PrinterStatusRow): Promise<void>
  insertHistory(row: PrintHistoryRow): Promise<void>
  /** Grava `<uid>/<printerId>/latest.jpg` no bucket `cams` e devolve o caminho. */
  uploadSnapshot(printerId: string, jpeg: Buffer | Uint8Array): Promise<string>
  /** Grava `<uid>/<nome>` no bucket `sliced-files` (upsert) e devolve o caminho. */
  uploadSliced(name: string, data: Buffer | Uint8Array, contentType: string): Promise<string>
  /** Catalogo de fatiados. Devolve `false` quando o (dono, sha256) já estava catalogado (não é erro). */
  insertSlicedFile(row: SlicedFileInsert): Promise<boolean>
  /** Registros sincronizados do app (tabela `records`), sem os apagados. */
  fetchRecords(kind: string): Promise<Array<{ id: string; data: unknown }>>
  /** Grava `<uid>/<printerId>/alerts/<alertId>.jpg` no bucket `cams` e devolve o caminho. */
  uploadAlertSnapshot(printerId: string, alertId: string, jpeg: Buffer | Uint8Array): Promise<string>
  insertAlert(row: AlertInsert): Promise<void>
  /** null se o alerta não existe (mais). */
  getAlertStatus(alertId: string): Promise<AlertStatus | null>
  /** Alertas ainda `open` desta impressora (para limpar os órfãos). */
  listOpenAlerts(printerId: string): Promise<Array<{ id: string; created_at: string }>>
  /** Só atualiza se o status atual estiver em `from` (não atropela uma resposta do app/ntfy). */
  updateAlert(alertId: string, patch: AlertPatch, from: AlertStatus[]): Promise<void>
  /** Envia um evento pelo canal privado (ex.: `printer:<id>`). */
  broadcast(channel: string, event: string, payload: unknown): Promise<void>
  /** Escuta um evento do canal privado. Chame antes de qualquer `broadcast` no mesmo canal. */
  onBroadcast(channel: string, event: string, cb: (payload: unknown) => void): { unsubscribe(): void }
}

const BUCKET = 'job-files'
const DAY_MS = 24 * 60 * 60 * 1000
const PAGE = 1000

const defaultFs: IdFs = {
  readFile: (p) => readFile(p, 'utf8'),
  writeFile: (p, d) => writeFile(p, d),
  mkdir: async (p) => {
    await mkdir(p, { recursive: true })
  },
}

function check(error: { message: string } | null | undefined, what: string): void {
  if (error) throw new Error(`${what}: ${error.message}`)
}

export function createCloud(config: AgentConfig, storage: SessionStorage, deps: CloudDeps = {}): Cloud {
  const client =
    deps.client ??
    createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    })
  const fs = deps.fs ?? defaultFs
  const newId = deps.randomUUID ?? randomUUID
  const now = deps.now ?? (() => new Date())
  const agentIdPath = deps.agentIdPath ?? join(process.cwd(), 'agent-id')
  let agentId: string | null = null
  const channels = new Map<string, { channel: RealtimeChannel; subscribed: boolean }>()

  async function getAgentId(): Promise<string> {
    if (agentId) return agentId
    try {
      const saved = (await fs.readFile(agentIdPath)).trim()
      if (saved) return (agentId = saved)
    } catch {
      // primeira execução
    }
    const id = newId()
    await fs.mkdir(dirname(agentIdPath))
    await fs.writeFile(agentIdPath, id)
    return (agentId = id)
  }

  async function userId(): Promise<string> {
    const { data } = await client.auth.getSession()
    const id = data.session?.user.id
    if (!id) throw new Error('Agente sem login. Entre novamente.')
    return id
  }

  async function closeJob(jobId: string, patch: Record<string, unknown>, what: string): Promise<void> {
    const id = await getAgentId()
    // Só fecha se ainda for deste agente e estiver rodando: não sobrescreve um job cancelado pelo app
    // nem um job que já foi reenfileirado e pego por outro agente.
    const { error } = await client
      .from('jobs')
      .update({ ...patch, finished_at: now().toISOString() })
      .eq('id', jobId)
      .eq('agent_id', id)
      .eq('status', 'running')
    check(error, what)
  }

  /** Lista uma pasta do bucket página por página (o limite padrão do storage é 100). */
  async function listAll(dir: string, what: string): Promise<Array<{ name: string; created_at?: string | null }>> {
    const all: Array<{ name: string; created_at?: string | null }> = []
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await client.storage.from(BUCKET).list(dir, { limit: PAGE, offset })
      check(error, what)
      const page = data ?? []
      all.push(...page)
      if (page.length < PAGE) return all
    }
  }

  return {
    async login(email, password) {
      const { error } = await client.auth.signInWithPassword({ email, password })
      if (error) throw new Error(`Não consegui entrar: ${error.message}`)
    },

    async isLoggedIn() {
      const { data } = await client.auth.getSession()
      return data.session !== null
    },

    async upsertAgent(info) {
      const id = await getAgentId()
      const { error } = await client.from('agents').upsert(
        {
          id,
          name: config.name,
          location_id: config.locationId,
          platform: info.platform,
          version: info.version,
          capabilities: info.capabilities,
          presets: info.presets,
          ...(info.printers ? { printers: info.printers } : {}),
          last_seen: now().toISOString(),
        },
        { onConflict: 'id' },
      )
      check(error, 'Não consegui registrar o agente')
      return id
    },

    userId,

    async updateAgentPrinters(printers) {
      const id = await getAgentId()
      const { error } = await client.from('agents').update({ printers }).eq('id', id)
      check(error, 'Não consegui atualizar as impressoras do agente')
    },

    async fetchWatchFolders() {
      const id = await getAgentId()
      const { data, error } = await client.from('agents').select('watch_folders, watch_folders_updated_at').eq('id', id).maybeSingle()
      check(error, 'Não consegui ler as pastas vigiadas')
      const row = data as { watch_folders?: unknown; watch_folders_updated_at?: string | null } | null
      return { watchFolders: row?.watch_folders ?? null, updatedAt: row?.watch_folders_updated_at ?? null }
    },

    async publishWatchFoldersActive(active, seenUpdatedAt) {
      const id = await getAgentId()
      const seen = seenUpdatedAt ? Date.parse(seenUpdatedAt) : Number.NaN
      const at = new Date(Number.isFinite(seen) ? Math.max(now().getTime(), seen) : now().getTime())
      const { error } = await client
        .from('agents')
        .update({ watch_folders_active: active, watch_folders_applied_at: at.toISOString() })
        .eq('id', id)
      check(error, 'Não consegui publicar as pastas vigiadas ativas')
    },

    async presence() {
      const id = await getAgentId()
      const { data, error } = await client
        .from('agents')
        .update({ last_seen: now().toISOString() })
        .eq('id', id)
        .select('paused')
        .maybeSingle()
      check(error, 'Não consegui atualizar a presença')
      return { paused: (data as { paused?: boolean } | null)?.paused === true }
    },

    async claim(caps) {
      const id = await getAgentId()
      const { data, error } = await client.rpc('claim_job', { p_agent: id, p_caps: caps })
      check(error, 'Não consegui pegar um trabalho')
      const rows = (data ?? []) as JobRow[]
      return rows[0] ?? null
    },

    async heartbeat(jobId) {
      const id = await getAgentId()
      const { data, error } = await client
        .from('jobs')
        .update({ heartbeat_at: now().toISOString() })
        .eq('id', jobId)
        .eq('agent_id', id)
        .select('status')
        .maybeSingle()
      check(error, 'Não consegui enviar o heartbeat')
      return data ? (data as { status: JobStatus }).status : 'lost'
    },

    finish: (jobId, result) => closeJob(jobId, { status: 'done', result }, 'Não consegui concluir o trabalho'),

    fail: (jobId, error) => closeJob(jobId, { status: 'failed', error }, 'Não consegui registrar a falha'),

    async release(jobId) {
      const id = await getAgentId()
      const { error } = await client
        .from('jobs')
        .update({ status: 'queued', agent_id: null, claimed_at: null, heartbeat_at: null })
        .eq('id', jobId)
        .eq('agent_id', id)
        .eq('status', 'running')
      check(error, 'Não consegui devolver o trabalho à fila')
    },

    async requeueStale() {
      const { data, error } = await client.rpc('requeue_stale_jobs')
      check(error, 'Não consegui limpar a fila')
      return typeof data === 'number' ? data : 0
    },

    async download(path) {
      const { data, error } = await client.storage.from(BUCKET).download(path)
      check(error, `Não consegui baixar ${path}`)
      if (!data) throw new Error(`Não consegui baixar ${path}: arquivo vazio`)
      return Buffer.from(await data.arrayBuffer())
    },

    async upload(path, data, contentType) {
      const { error } = await client.storage.from(BUCKET).upload(path, data, { contentType, upsert: true })
      check(error, `Não consegui enviar ${path}`)
    },

    async removeFiles(paths) {
      if (paths.length === 0) return
      const { error } = await client.storage.from(BUCKET).remove(paths)
      check(error, 'Não consegui apagar arquivos')
    },

    async listOldOutputs(days) {
      const uid = await userId()
      const limit = now().getTime() - days * DAY_MS
      const folders = await listAll(uid, 'Não consegui listar arquivos')
      const old: string[] = []
      for (const folder of folders) {
        const dir = `${uid}/${folder.name}`
        const files = await listAll(dir, 'Não consegui listar arquivos')
        for (const f of files) {
          if (f.created_at && new Date(f.created_at).getTime() < limit) old.push(`${dir}/${f.name}`)
        }
      }
      return old
    },

    async upsertPrinterStatus(row) {
      const agent = await getAgentId()
      const { error } = await client
        .from('printer_status')
        .upsert({ ...row, agent_id: agent, updated_at: now().toISOString() }, { onConflict: 'owner_id,printer_id' })
      check(error, 'Não consegui atualizar o status da impressora')
    },

    async insertHistory(row) {
      const { error } = await client.from('print_history').insert({ ...row, deducted: false })
      // violação do índice único (dono, impressora, external_id): este trabalho já foi gravado
      if ((error as { code?: string } | null)?.code === '23505') return
      check(error, 'Não consegui gravar o histórico')
    },

    async uploadSnapshot(printerId, jpeg) {
      const path = `${await userId()}/${printerId}/latest.jpg`
      const { error } = await client.storage.from('cams').upload(path, jpeg, { contentType: 'image/jpeg', upsert: true })
      check(error, 'Não consegui enviar a foto')
      return path
    },

    async uploadSliced(name, data, contentType) {
      const path = `${await userId()}/${name}`
      const { error } = await client.storage.from('sliced-files').upload(path, data, { contentType, upsert: true })
      check(error, 'Não consegui enviar o fatiado')
      return path
    },

    async insertSlicedFile(row) {
      const agent = await getAgentId()
      const { error } = await client.from('sliced_files').insert({ ...row, agent_id: agent })
      // 23505 = unique (owner_id, sha256): já catalogado
      if (error && (error as { code?: string }).code === '23505') return false
      check(error, 'Não consegui registrar o fatiado')
      return true
    },

    async fetchRecords(kind) {
      const { data, error } = await client.from('records').select('id, data').eq('kind', kind).eq('deleted', false)
      check(error, 'Não consegui ler os registros')
      return (data ?? []) as Array<{ id: string; data: unknown }>
    },

    async uploadAlertSnapshot(printerId, alertId, jpeg) {
      const path = `${await userId()}/${printerId}/alerts/${alertId}.jpg`
      const { error } = await client.storage.from('cams').upload(path, jpeg, { contentType: 'image/jpeg', upsert: true })
      check(error, 'Não consegui enviar a foto do alerta')
      return path
    },

    async insertAlert(row) {
      const { error } = await client.from('ai_alerts').insert(row)
      check(error, 'Não consegui registrar o alerta')
    },

    async getAlertStatus(alertId) {
      const { data, error } = await client.from('ai_alerts').select('status').eq('id', alertId).maybeSingle()
      check(error, 'Não consegui ler o alerta')
      return data ? (data as { status: AlertStatus }).status : null
    },

    async listOpenAlerts(printerId) {
      const { data, error } = await client.from('ai_alerts').select('id, created_at').eq('printer_id', printerId).eq('status', 'open')
      check(error, 'Não consegui listar os alertas abertos')
      return (data ?? []) as Array<{ id: string; created_at: string }>
    },

    async updateAlert(alertId, patch, from) {
      const { error } = await client
        .from('ai_alerts')
        .update({
          ...patch,
          // reabrir (a pausa pedida pelo ntfy não aconteceu) limpa quem resolveu
          ...(patch.status === 'open' ? { resolved_by: null } : {}),
          resolved_at: patch.status === 'open' ? null : now().toISOString(),
          // o token só serve enquanto o alerta está aberto
          action_token_hash: null,
        })
        .eq('id', alertId)
        .in('status', from)
      check(error, 'Não consegui atualizar o alerta')
    },

    async broadcast(name, event, payload) {
      let entry = channels.get(name)
      if (!entry) {
        entry = { channel: client.channel(name, { config: { private: true } }), subscribed: false }
        channels.set(name, entry)
      }
      if (!entry.subscribed) {
        entry.subscribed = true
        entry.channel.subscribe()
      }
      const r = await entry.channel.send({ type: 'broadcast', event, payload })
      if (r !== 'ok') throw new Error(`Não consegui enviar pelo canal ${name}: ${String(r)}`)
    },

    onBroadcast(name, event, cb) {
      if (channels.has(name)) throw new Error(`O canal ${name} já está ativo`)
      const channel = client.channel(name, { config: { private: true } })
      channels.set(name, { channel, subscribed: true })
      channel.on('broadcast', { event }, (msg: { payload?: unknown }) => cb(msg.payload)).subscribe()
      return {
        unsubscribe: () => {
          channels.delete(name)
          void client.removeChannel(channel)
        },
      }
    },

    onJobInserted(cb, channelName = 'agent-jobs') {
      const channel = client
        .channel(channelName)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'jobs' }, (payload) =>
          cb(payload.new as JobRow),
        )
        .subscribe()
      return {
        unsubscribe: () => {
          void client.removeChannel(channel)
        },
      }
    },
  }
}
