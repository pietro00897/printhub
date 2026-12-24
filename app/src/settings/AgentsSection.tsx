import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { isOnline, removeAgent, setPaused } from '../agents/agentsClient'
import { useAgents } from '../agents/useAgents'
import { friendlyError } from '../cloud/friendlyError'
import { repo } from '../db/repo'
import { openExternal } from '../platform/openExternal'
import type { Agent } from '../domain/types'
import { secondaryButtonCls } from '../ui/fields'
import { Chip, SectionTitle, errorCls, surfaceCls } from '../ui/layout'
import { WatchFoldersBlock, type WatchDraft } from './WatchFoldersBlock'

const AGENT_HELP_URL = 'https://github.com/pietro00897/printhub/blob/main/agent/README.md'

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

function AgentCard({ agent, locationName, now, onChanged, draft, onDraftChange }: {
  agent: Agent
  locationName: string | null
  now: number
  onChanged: () => void
  draft: WatchDraft | null
  onDraftChange: (d: WatchDraft | null) => void
}) {
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const online = isOnline(agent, now)
  const run = async (fn: () => Promise<void>) => {
    try {
      await fn()
      setError(null)
      onChanged()
    } catch (e) {
      setError(friendlyError(e, { fallback: 'Não consegui alterar o agente. Tente de novo em instantes.' }))
    }
  }
  return (
    <li aria-label={`Agente ${agent.name}`} className={`space-y-2 p-4 ${surfaceCls}`}>
      <div className="flex flex-wrap items-center gap-2">
        <strong>{agent.name}</strong>
        {locationName && <span className="text-sm text-zinc-500">{locationName}</span>}
        <Chip tone={online ? 'ok' : 'neutral'}>{online ? 'Online' : 'Offline'}</Chip>
        {agent.paused && <Chip tone="warn">Pausado</Chip>}
      </div>
      <p className="text-[12.5px] text-zinc-500">{lastSeenText(agent, now)} · v{agent.version || '?'} · {agent.platform}</p>
      <p className="text-[12.5px] text-zinc-500">Capacidades: {agent.capabilities.length ? agent.capabilities.join(', ') : 'nenhuma'}</p>
      <p className="text-[12.5px] text-zinc-500">{presetsText(agent)}</p>
      {error && <p role="alert" className={errorCls}>{error}</p>}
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
      <WatchFoldersBlock agent={agent} online={online} now={now} draft={draft} onDraftChange={onDraftChange} onSaved={onChanged} />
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
  const [drafts, setDrafts] = useState<Record<string, WatchDraft>>({})
  const setDraft = (id: string, d: WatchDraft | null) =>
    setDrafts((prev) => {
      const { [id]: _old, ...rest } = prev
      return d ? { ...rest, [id]: d } : rest
    })
  const locationName = (id: string | null) => (id ? (locations.find((l) => l.id === id)?.name ?? null) : null)

  return (
    <section className="space-y-4">
      <SectionTitle>Agentes</SectionTitle>
      {!online ? (
        <p className="text-sm text-zinc-500">
          {Object.keys(drafts).length > 0
            ? 'Sem internet: o que você estava editando nas pastas foi guardado e volta quando a conexão voltar.'
            : 'Sem internet: os agentes e as pastas aparecem quando a conexão voltar.'}
        </p>
      ) : loading ? (
        <p className="text-sm text-zinc-500">Carregando agentes…</p>
      ) : error ? (
        <p role="alert" className={errorCls}>{error}</p>
      ) : agents.length === 0 ? (
        <div className="space-y-1 text-sm text-zinc-500">
          <p>Nenhum agente instalado.</p>
          <p>
            O agente é opcional: é um programa que roda num computador perto das impressoras e só é preciso para
            acompanhar e mandar imprimir por aqui. Orçamentos, estoque e projetos funcionam sem ele.{' '}
            <button
              type="button"
              className="font-semibold text-orange-700 underline underline-offset-2 dark:text-orange-300"
              onClick={() => void openExternal(AGENT_HELP_URL).catch(() => {})}
            >
              Veja como instalar o agente
            </button>
            .
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {agents.map((a) => <AgentCard key={a.id} agent={a} locationName={locationName(a.locationId)} now={now} onChanged={() => void refresh()} draft={drafts[a.id] ?? null} onDraftChange={(d) => setDraft(a.id, d)} />)}
        </ul>
      )}
    </section>
  )
}
