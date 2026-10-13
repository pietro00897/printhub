import { createContext, useContext } from 'react'

export type SyncStatus = 'idle' | 'syncing' | 'error' | 'offline'

export const SYNC_LABELS: Record<SyncStatus, string> = {
  idle: 'Sincronizado',
  syncing: 'Sincronizando…',
  error: 'Erro ao sincronizar',
  offline: 'Offline',
}

export const SyncContext = createContext<{ status: SyncStatus; requestSync: () => Promise<void> }>({
  status: 'idle',
  requestSync: async () => {},
})

export const useSync = () => useContext(SyncContext)
