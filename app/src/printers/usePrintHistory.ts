import { useEffect, useState } from 'react'
import type { PrintHistory } from '../domain/types'
import { listHistory } from './printersClient'

export function usePrintHistory(printerId: string | undefined, limit = 20): { history: PrintHistory[]; loading: boolean; error: string | null } {
  const [state, setState] = useState<{ key: string; history: PrintHistory[]; error: string | null } | null>(null)
  const key = printerId ? `${printerId}:${limit}` : null

  useEffect(() => {
    if (!printerId || !key) return
    let active = true
    listHistory(printerId, limit)
      .then((history) => { if (active) setState({ key, history, error: null }) })
      .catch((e) => { if (active) setState({ key, history: [], error: e instanceof Error ? e.message : String(e) }) })
    return () => { active = false }
  }, [printerId, limit, key])

  const current = state && state.key === key ? state : null
  return { history: current?.history ?? [], loading: !!key && !current, error: current?.error ?? null }
}
