import { useEffect, useState } from 'react'
import { useOnline } from '../app/useOnline'
import type { AiAlert } from '../domain/types'
import { listAlerts, listOpenAlerts, watchAlerts } from './aiClient'
import { isStaleOpenAlert } from './alertStale'

export const ALERTS_POLL_MS = 30_000

const listeners = new Set<() => void>()

/** Avisa os outros usos do hook logo após uma ação (pausar/ignorar), sem esperar o Realtime. */
export function notifyAlertsChanged(): void {
  listeners.forEach((l) => l())
}

/**
 * Com `printerId`: os últimos 20 alertas da impressora. Sem ele: só os alertas abertos de todas.
 * `open` são os alertas com status `open` da lista carregada, menos os com mais de 2 h (órfãos: não contam em selos nem banners).
 */
export function useAiAlerts(printerId?: string): { alerts: AiAlert[]; open: AiAlert[] } {
  const online = useOnline()
  // `at`: quando a lista foi lida (a idade dos alertas se mede a partir daí, sem chamar Date.now no render)
  const [loaded, setLoaded] = useState<{ alerts: AiAlert[]; at: number }>({ alerts: [], at: 0 })

  useEffect(() => {
    if (!online) return
    let active = true
    const load = () => {
      const p = printerId ? listAlerts(printerId, 20) : listOpenAlerts()
      p.then((rows) => { if (active) setLoaded({ alerts: rows, at: Date.now() }) }).catch(() => {})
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

  const list = online ? loaded.alerts : []
  return { alerts: list, open: list.filter((a) => a.status === 'open' && !isStaleOpenAlert(a, loaded.at)) }
}
