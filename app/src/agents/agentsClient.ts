import { supabase } from '../cloud/supabase'
import type { ActiveWatchFolder, Agent, PrinterProfile, SlicerKind, WatchFolder, WatchSource } from '../domain/types'

export const ONLINE_WINDOW_MS = 90_000
export const CAPABLE_WINDOW_MS = 24 * 60 * 60 * 1000

interface AgentRow {
  id: string
  name: string
  location_id: string | null
  platform: string
  version: string
  capabilities: string[]
  presets: Agent['presets']
  printers: Agent['printers'] | null
  watch_folders?: unknown
  watch_folders_active?: unknown
  watch_folders_applied_at?: string | null
  watch_folders_updated_at?: string | null
  paused: boolean
  last_seen: string | null
  created_at: string
}

const SOURCES: WatchSource[] = ['flash-studio', 'orcaslicer', 'folder']

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Lista desejada: qualquer coisa fora do formato vira null (padrão do agente). */
function parseDesired(raw: unknown): WatchFolder[] | null {
  if (!Array.isArray(raw)) return null
  return raw.filter(isObj).filter((o) => typeof o.path === 'string').map((o) => ({
    path: o.path as string,
    source: SOURCES.includes(o.source as WatchSource) ? (o.source as WatchSource) : 'folder',
    recursive: o.recursive === true,
  }))
}

function parseActive(raw: unknown): ActiveWatchFolder[] {
  if (!Array.isArray(raw)) return []
  return raw.filter(isObj).filter((o) => typeof o.path === 'string').map((o) => ({
    path: o.path as string,
    resolvedPath: typeof o.resolvedPath === 'string' ? o.resolvedPath : null,
    source: typeof o.source === 'string' ? o.source : 'folder',
    recursive: o.recursive === true,
    extensions: Array.isArray(o.extensions) ? o.extensions.filter((e): e is string => typeof e === 'string') : [],
    status: o.status === 'missing' || o.status === 'error' ? o.status : 'ok',
    ...(typeof o.message === 'string' && o.message !== '' ? { message: o.message } : {}),
  }))
}

function fromRow(r: AgentRow): Agent {
  return {
    id: r.id,
    name: r.name,
    locationId: r.location_id,
    platform: r.platform,
    version: r.version,
    capabilities: r.capabilities ?? [],
    presets: r.presets ?? {},
    printers: r.printers ?? [],
    watchFolders: parseDesired(r.watch_folders),
    watchFoldersActive: parseActive(r.watch_folders_active),
    watchFoldersAppliedAt: r.watch_folders_applied_at ?? null,
    watchFoldersUpdatedAt: r.watch_folders_updated_at ?? null,
    paused: r.paused,
    lastSeen: r.last_seen,
    createdAt: r.created_at,
  }
}

export async function listAgents(): Promise<Agent[]> {
  const { data, error } = await supabase.from('agents').select('*').order('created_at')
  if (error) throw new Error(error.message)
  return ((data ?? []) as AgentRow[]).map(fromRow)
}

export async function setPaused(id: string, paused: boolean): Promise<void> {
  const { error } = await supabase.from('agents').update({ paused }).eq('id', id)
  if (error) throw new Error(error.message)
}

/** Grava as pastas desejadas junto com a hora (pendente = updated_at > applied_at). `null` = padrão do agente. */
export async function saveWatchFolders(id: string, folders: WatchFolder[] | null): Promise<void> {
  const watch_folders = folders === null ? null : folders.map((f) => ({ path: f.path, source: f.source, recursive: f.recursive }))
  const { error } = await supabase.from('agents').update({ watch_folders, watch_folders_updated_at: new Date().toISOString() }).eq('id', id)
  if (error) throw Object.assign(new Error(error.message), { code: (error as { code?: string }).code })
}

export async function removeAgent(id: string): Promise<void> {
  const { error } = await supabase.from('agents').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

function age(agent: Agent, now: number): number {
  return agent.lastSeen ? now - new Date(agent.lastSeen).getTime() : Infinity
}

export function isOnline(agent: Agent, now: number = Date.now()): boolean {
  return age(agent, now) < ONLINE_WINDOW_MS
}

/** Existe um agente (não pausado) com a capacidade, visto dentro da janela? */
export function hasCapability(agents: Agent[], cap: string, now: number = Date.now(), withinMs: number = CAPABLE_WINDOW_MS): boolean {
  return agents.some((a) => !a.paused && a.capabilities.includes(cap) && age(a, now) < withinMs)
}

/** Fatiador da impressora; registros antigos usam o padrão pelo nome. */
export function printerSlicer(printer: Pick<PrinterProfile, 'name' | 'slicer'>): SlicerKind {
  return printer.slicer ?? (/ad5x|flashforge/i.test(printer.name) ? 'orca-flashforge' : 'orca')
}

/** União (sem repetição) dos perfis dos agentes para um fatiador. */
export function presetOptions(agents: Agent[], slicer: SlicerKind, kind: 'machine' | 'process' | 'filament'): string[] {
  const all = agents.flatMap((a) => a.presets[slicer]?.[kind] ?? [])
  return [...new Set(all)].sort((a, b) => a.localeCompare(b))
}
