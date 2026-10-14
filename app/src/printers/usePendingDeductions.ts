import { useEffect, useState } from 'react'
import { useOnline } from '../app/useOnline'
import type { PrintHistory } from '../domain/types'
import { listPendingDeductions, watchHistory } from './printersClient'

export const PENDING_POLL_MS = 60_000

const listeners = new Set<() => void>()

/** Avisa os outros usos do hook (banner e badge) logo após dar baixa/pular, sem esperar o Realtime. */
export function notifyPendingChanged(): void {
  listeners.forEach((l) => l())
}

/** Impressões concluídas ainda sem baixa de filamento. */
export function usePendingDeductions(): PrintHistory[] {
  const online = useOnline()
  const [items, setItems] = useState<PrintHistory[]>([])

  useEffect(() => {
    if (!online) return
    let active = true
    const load = () => {
      listPendingDeductions()
        .then((rows) => { if (active) setItems(rows) })
        .catch(() => {})
    }
    const first = setTimeout(load, 0)
    const timer = setInterval(load, PENDING_POLL_MS)
    const unwatch = watchHistory(load)
    listeners.add(load)
    return () => {
      active = false
      clearTimeout(first)
      clearInterval(timer)
      unwatch()
      listeners.delete(load)
    }
  }, [online])

  return online ? items : []
}
