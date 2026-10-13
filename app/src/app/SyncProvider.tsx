import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { db } from '../db/db'
import { syncOnce } from '../sync/syncEngine'
import type { RemoteStore } from '../sync/types'
import { useOnline } from './useOnline'

export type SyncStatus = 'idle' | 'syncing' | 'error' | 'offline'

export const SYNC_LABELS: Record<SyncStatus, string> = {
  idle: 'Sincronizado',
  syncing: 'Sincronizando…',
  error: 'Erro ao sincronizar',
  offline: 'Offline',
}

const SyncContext = createContext<{ status: SyncStatus; requestSync: () => Promise<void> }>({
  status: 'idle',
  requestSync: async () => {},
})

export function SyncProvider({ remote, intervalMs = 60_000, children }: { remote: RemoteStore; intervalMs?: number; children: ReactNode }) {
  const online = useOnline()
  const [status, setStatus] = useState<SyncStatus>('idle')
  const running = useRef(false)

  const requestSync = useCallback(async () => {
    if (!navigator.onLine) {
      setStatus('offline')
      return
    }
    if (running.current) return
    running.current = true
    setStatus('syncing')
    try {
      await syncOnce(db, remote)
      setStatus('idle')
    } catch {
      setStatus('error')
    } finally {
      running.current = false
    }
  }, [remote])

  useEffect(() => {
    if (online) void requestSync()
    else setStatus('offline')
  }, [online, requestSync])

  useEffect(() => {
    const timer = setInterval(() => void requestSync(), intervalMs)
    return () => clearInterval(timer)
  }, [requestSync, intervalMs])

  return <SyncContext.Provider value={{ status, requestSync }}>{children}</SyncContext.Provider>
}

export const useSync = () => useContext(SyncContext)
