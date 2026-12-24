import { useCallback, useEffect, useState } from 'react'
import { useOnline } from '../app/useOnline'
import { friendlyError, isNetworkError } from '../cloud/friendlyError'
import type { Agent } from '../domain/types'
import { listAgents } from './agentsClient'

export const AGENTS_POLL_MS = 15_000
export const AGENTS_NETWORK_MSG = 'Não consegui carregar os agentes. Confira a internet.'

/** Frase da tela quando a lista de agentes não veio. */
export function agentsLoadError(e: unknown): string {
  return isNetworkError(e) ? AGENTS_NETWORK_MSG : `Não consegui carregar os agentes. ${friendlyError(e)}`
}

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
      setError(agentsLoadError(e))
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
