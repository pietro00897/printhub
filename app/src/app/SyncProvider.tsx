import { liveQuery } from 'dexie'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { db } from '../db/db'
import { getDeviceId } from '../db/device'
import { gcLocalFiles } from '../files/fileStore'
import { hasDirty } from '../sync/hasDirty'
import { syncOnce } from '../sync/syncEngine'
import type { RemoteStore } from '../sync/types'
import { SyncContext, type SyncStatus } from './syncContext'
import { useOnline } from './useOnline'
import { markFirstSync } from './firstSync'
import { runQuoteCleanup } from '../quotes/cleanup'

export function SyncProvider({ remote, intervalMs = 60_000, pushDelayMs = 1000, children }: { remote: RemoteStore; intervalMs?: number; pushDelayMs?: number; children: ReactNode }) {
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
          void markFirstSync(db).catch((e) => console.error('Falha ao marcar a primeira sincronização', e))
          setStatus('idle')
          // limpeza não bloqueia nem derruba o sync
          void getDeviceId(db).then((id) => gcLocalFiles(id, db)).catch((e) => console.error('Falha ao limpar arquivos locais', e))
          // Depois do sync (com os dados de todos os aparelhos): orçamentos parados, se a pessoa ligou em Config.
          void runQuoteCleanup(db).catch((e) => console.error('Falha ao limpar orçamentos antigos', e))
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

  // Qualquer gravação local (de qualquer tela) sobe logo, sem esperar o intervalo.
  // O atraso junta gravações em sequência (ex.: rolo + evento de cadastro) num sync só.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const sub = liveQuery(() => hasDirty(db)).subscribe({
      next: (dirty) => {
        clearTimeout(timer)
        if (dirty) timer = setTimeout(() => void requestSync(), pushDelayMs)
      },
      error: (e) => console.error('Falha ao observar alterações locais', e),
    })
    return () => {
      clearTimeout(timer)
      sub.unsubscribe()
    }
  }, [requestSync, pushDelayMs])

  useEffect(() => {
    const timer = setInterval(() => void requestSync(), intervalMs)
    return () => clearInterval(timer)
  }, [requestSync, intervalMs])

  return <SyncContext.Provider value={{ status: online ? status : 'offline', requestSync }}>{children}</SyncContext.Provider>
}

