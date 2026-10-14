import { useCallback, useEffect, useState } from 'react'
import { useOnline } from '../app/useOnline'
import type { Agent } from '../domain/types'
import { listAgents } from './agentsClient'

export const AGENTS_POLL_MS = 15_000

export function useAgents(): { agents: Agent[]; loading: boolean; error: string | null; online: boolean; refresh: () => Promise<void> } {
  const online = useOnline()
  const [agents, setAgents] = useState<Agent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setAgents(await listAgents())
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!online) return
    const first = setTimeout(() => void refresh(), 0)
    const timer = setInterval(() => void refresh(), AGENTS_POLL_MS)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [online, refresh])

  // Offline: sem consulta e sem lista (os dados antigos não valem).
  if (!online) return { agents: [], loading: false, error: null, online, refresh }
  return { agents, loading, error, online, refresh }
}
