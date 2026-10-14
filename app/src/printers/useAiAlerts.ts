import { useEffect, useState } from 'react'
import { useOnline } from '../app/useOnline'
import type { AiAlert } from '../domain/types'
import { listAlerts, listOpenAlerts, watchAlerts } from './aiClient'

export const ALERTS_POLL_MS = 30_000

const listeners = new Set<() => void>()

/** Avisa os outros usos do hook logo após uma ação (pausar/ignorar), sem esperar o Realtime. */
export function notifyAlertsChanged(): void {
  listeners.forEach((l) => l())
}

/**
 * Com `printerId`: os últimos 20 alertas da impressora. Sem ele: só os alertas abertos de todas.
 * `open` são os alertas com status `open` da lista carregada.
 */
export function useAiAlerts(printerId?: string): { alerts: AiAlert[]; open: AiAlert[] } {
  const online = useOnline()
  const [alerts, setAlerts] = useState<AiAlert[]>([])

  useEffect(() => {
    if (!online) return
    let active = true
    const load = () => {
      const p = printerId ? listAlerts(printerId, 20) : listOpenAlerts()
      p.then((rows) => { if (active) setAlerts(rows) }).catch(() => {})
    }
    const first = setTimeout(load, 0)
    const timer = setInterval(load, ALERTS_POLL_MS)
    const unwatch = watchAlerts(load)
    listeners.add(load)
    return () => {
      active = false
      clearTimeout(first)
      clearInterval(timer)
      unwatch()
      listeners.delete(load)
    }
  }, [online, printerId])

  const list = online ? alerts : []
  return { alerts: list, open: list.filter((a) => a.status === 'open') }
}
