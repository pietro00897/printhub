import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { isOnline, removeAgent, setPaused } from '../agents/agentsClient'
import { useAgents } from '../agents/useAgents'
import { repo } from '../db/repo'
import type { Agent } from '../domain/types'
import { secondaryButtonCls } from '../ui/fields'

function lastSeenText(agent: Agent, now: number): string {
  if (!agent.lastSeen) return 'nunca visto'
  const s = Math.max(0, Math.round((now - new Date(agent.lastSeen).getTime()) / 1000))
  if (s < 60) return `visto há ${s} s`
  if (s < 3600) return `visto há ${Math.floor(s / 60)} min`
  if (s < 86400) return `visto há ${Math.floor(s / 3600)} h`
  return `visto há ${Math.floor(s / 86400)} d`
}

function presetsText(agent: Agent): string {
  const parts = Object.entries(agent.presets).map(([slicer, p]) => {
    const n = (p?.machine?.length ?? 0) + (p?.process?.length ?? 0) + (p?.filament?.length ?? 0)
    return `${slicer}: ${n} perfis`
  })
  return parts.length ? parts.join(' · ') : 'nenhum perfil exportado'
}

function AgentCard({ agent, locationName, now, onChanged }: { agent: Agent; locationName: string | null; now: number; onChanged: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const online = isOnline(agent, now)
  const run = async (fn: () => Promise<void>) => {
    try {
      await fn()
      setError(null)
      onChanged()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <li aria-label={`Agente ${agent.name}`} className="space-y-2 rounded-xl bg-white p-4 shadow-sm dark:bg-zinc-900">
      <div className="flex flex-wrap items-center gap-2">
        <strong>{agent.name}</strong>
        {locationName && <span className="text-sm text-zinc-500">{locationName}</span>}
        <span className={`rounded-full px-2 text-xs ${online ? 'bg-green-100 text-green-800' : 'bg-zinc-200 text-zinc-700'}`}>{online ? 'Online' : 'Offline'}</span>
        {agent.paused && <span className="rounded-full bg-amber-100 px-2 text-xs text-amber-800">Pausado</span>}
      </div>
      <p className="text-xs text-zinc-500">{lastSeenText(agent, now)} · v{agent.version || '?'} · {agent.platform}</p>
      <p className="text-xs text-zinc-500">Capacidades: {agent.capabilities.length ? agent.capabilities.join(', ') : 'nenhuma'}</p>
      <p className="text-xs text-zinc-500">{presetsText(agent)}</p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={secondaryButtonCls} onClick={() => void run(() => setPaused(agent.id, !agent.paused))}>
          {agent.paused ? 'Retomar' : 'Pausar'}
        </button>
        {confirming ? (
          <>
            <button type="button" className={secondaryButtonCls} onClick={() => void run(() => removeAgent(agent.id))}>Confirmar remoção</button>
            <button type="button" className={secondaryButtonCls} onClick={() => setConfirming(false)}>Cancelar</button>
          </>
        ) : (
          <button type="button" className={secondaryButtonCls} onClick={() => setConfirming(true)}>Remover</button>
        )}
      </div>
    </li>
  )
}

export function AgentsSection() {
  const { agents, loading, error, online, refresh } = useAgents()
  const locations = useLiveQuery(() => repo.locations.list(), []) ?? []
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(t)
  }, [])
  const locationName = (id: string | null) => (id ? (locations.find((l) => l.id === id)?.name ?? null) : null)

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold">Agentes</h2>
      {!online ? (
        <p className="text-sm text-zinc-500">Os agentes precisam de internet para aparecer aqui.</p>
      ) : loading ? (
        <p className="text-sm text-zinc-500">Carregando agentes…</p>
      ) : error ? (
        <p role="alert" className="text-sm text-red-700">Não consegui carregar os agentes: {error}</p>
      ) : agents.length === 0 ? (
        <p className="text-sm text-zinc-500">Nenhum agente instalado. Veja agent/README.md.</p>
      ) : (
        <ul className="space-y-2">
          {agents.map((a) => <AgentCard key={a.id} agent={a} locationName={locationName(a.locationId)} now={now} onChanged={() => void refresh()} />)}
        </ul>
      )}
    </section>
  )
}
