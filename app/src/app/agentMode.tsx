import { useEffect, useRef, useState, type ReactNode } from 'react'
import { listAgents } from '../agents/agentsClient'
import type { Agent } from '../domain/types'
import { AgentModeContext } from './agentModeContext'

const AGENT_MODE_POLL_MS = 120_000
const storageKey = (userId: string) => `printhub:hasAgent:${userId}`

function readStored(userId: string): boolean {
  try {
    return localStorage.getItem(storageKey(userId)) === '1'
  } catch {
    return false
  }
}

function store(userId: string, value: boolean) {
  try {
    localStorage.setItem(storageKey(userId), value ? '1' : '0')
  } catch {
    // armazenamento indisponível: vale só nesta sessão
  }
}

/**
 * Consulta se a conta tem agente ao abrir, ao voltar a internet ou o app para a frente, e a cada 2 min.
 * Guarda a última resposta por conta: offline ou com erro, vale a última que deu certo (quem tem
 * agente não perde as telas dele por um tropeço de rede).
 */
export function AgentModeProvider({ userId, load = listAgents, intervalMs = AGENT_MODE_POLL_MS, children }: {
  userId: string
  load?: () => Promise<Agent[]>
  intervalMs?: number
  children: ReactNode
}) {
  const [state, setState] = useState(() => ({ userId, hasAgent: readStored(userId) }))
  // Outra conta: começa pela resposta guardada dela, não pela da anterior.
  if (state.userId !== userId) setState({ userId, hasAgent: readStored(userId) })
  // A função de consulta pode mudar a cada render (testes passam uma nova): não reinicia o ciclo.
  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  })
  useEffect(() => {
    let active = true
    const check = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return
      void loadRef.current().then((agents) => {
        if (!active) return
        const has = agents.length > 0
        store(userId, has)
        setState({ userId, hasAgent: has })
      }).catch(() => {})
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') check()
    }
    check()
    const timer = setInterval(check, intervalMs)
    window.addEventListener('online', check)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('online', check)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [userId, intervalMs])
  return <AgentModeContext.Provider value={state.userId === userId ? state.hasAgent : readStored(userId)}>{children}</AgentModeContext.Provider>
}
