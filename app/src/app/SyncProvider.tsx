import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { db } from '../db/db'
import { getDeviceId } from '../db/device'
import { gcLocalFiles } from '../files/fileStore'
import { syncOnce } from '../sync/syncEngine'
import type { RemoteStore } from '../sync/types'
import { SyncContext, type SyncStatus } from './syncContext'
import { useOnline } from './useOnline'

export function SyncProvider({ remote, intervalMs = 60_000, children }: { remote: RemoteStore; intervalMs?: number; children: ReactNode }) {
  const online = useOnline()
  const [status, setStatus] = useState<SyncStatus>('idle')
  const running = useRef(false)
  const pending = useRef(false)

  const requestSync = useCallback(async (): Promise<void> => {
    // Offline o status exibido já vira 'offline' (derivado de useOnline); só não tenta.
    if (!navigator.onLine) return
    if (running.current) {
      pending.current = true
      return
    }
    running.current = true
    try {
      do {
        pending.current = false
        setStatus('syncing')
        try {
          await syncOnce(db, remote)
          setStatus('idle')
          // limpeza não bloqueia nem derruba o sync
          void getDeviceId(db).then((id) => gcLocalFiles(id, db)).catch((e) => console.error('Falha ao limpar arquivos locais', e))
        } catch (e) {
          console.error('Falha na sincronização', e)
          setStatus('error')
        }
      } while (pending.current)
    } finally {
      running.current = false
    }
  }, [remote])

  useEffect(() => {
    if (online) void requestSync()
  }, [online, requestSync])

  useEffect(() => {
    const timer = setInterval(() => void requestSync(), intervalMs)
    return () => clearInterval(timer)
  }, [requestSync, intervalMs])

  return <SyncContext.Provider value={{ status: online ? status : 'offline', requestSync }}>{children}</SyncContext.Provider>
}

