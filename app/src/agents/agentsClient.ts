import { supabase } from '../cloud/supabase'
import type { Agent, PrinterProfile, SlicerKind } from '../domain/types'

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
  paused: boolean
  last_seen: string | null
  created_at: string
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
