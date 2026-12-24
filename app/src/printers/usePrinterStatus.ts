import { useEffect, useState } from 'react'
import { useOnline } from '../app/useOnline'
import { friendlyError } from '../cloud/friendlyError'
import type { PrinterStatus } from '../domain/types'
import { listStatus, watchStatus } from './printersClient'

export const STATUS_POLL_MS = 30_000

/** Status ao vivo (só online; não passa pelo Dexie). Map por printerId. */
export function usePrinterStatus(): { statuses: Map<string, PrinterStatus>; loading: boolean; error: string | null } {
  const online = useOnline()
  const [statuses, setStatuses] = useState<Map<string, PrinterStatus>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!online) return
    let active = true
    const load = () => {
      listStatus()
        .then((rows) => {
          if (!active) return
          setStatuses(new Map(rows.map((s) => [s.printerId, s])))
          setError(null)
        })
        .catch((e) => { if (active) setError(friendlyError(e, { fallback: 'Não consegui atualizar o estado das impressoras. Tente de novo em instantes.' })) })
        .finally(() => { if (active) setLoading(false) })
    }
    const first = setTimeout(load, 0)
    const timer = setInterval(load, STATUS_POLL_MS)
    const unwatch = watchStatus((s) => {
      if (active) setStatuses((prev) => new Map(prev).set(s.printerId, s))
    })
    return () => {
      active = false
      clearTimeout(first)
      clearInterval(timer)
      unwatch()
    }
  }, [online])

  if (!online) return { statuses: new Map(), loading: false, error: null }
  return { statuses, loading, error }
}
