import { useCallback, useEffect, useRef, useState } from 'react'
import { classifySlicedError, listSlicedFiles, thumbUrls, type SlicedFile } from './slicedClient'

export type SlicedStatus = 'loading' | 'ready' | 'empty' | 'offline' | 'error' | 'signed-out'

export interface UseSlicedFiles {
  status: SlicedStatus
  files: SlicedFile[]
  thumbs: Map<string, string>
  error: string | null
  /** Atualização em andamento com a lista já na tela. */
  refreshing: boolean
  /** Falha ao atualizar com a lista mantida na tela (status segue 'ready'). */
  staleReason: 'offline' | 'error' | null
  reload: () => void
}

const NO_THUMBS = new Map<string, string>()

export function useSlicedFiles(limit = 50): UseSlicedFiles {
  const [state, setState] = useState<Omit<UseSlicedFiles, 'reload'>>({ status: 'loading', files: [], thumbs: NO_THUMBS, error: null, refreshing: false, staleReason: null })
  const seq = useRef(0)

  const load = useCallback(async () => {
    const mine = ++seq.current
    setState((s) => (s.files.length && !s.refreshing ? { ...s, refreshing: true } : s))
    try {
      const files = await listSlicedFiles({ limit })
      const thumbs = await thumbUrls(files)
      if (mine !== seq.current) return
      setState({ status: files.length ? 'ready' : 'empty', files, thumbs, error: null, refreshing: false, staleReason: null })
    } catch (e) {
      if (mine !== seq.current) return
      const err = classifySlicedError(e)
      setState((s) => {
        if (s.files.length) return { ...s, refreshing: false, error: err.message, staleReason: err.kind === 'offline' ? 'offline' : 'error' }
        const status: SlicedStatus = err.kind === 'offline' ? 'offline' : err.kind === 'auth' ? 'signed-out' : 'error'
        return { status, files: [], thumbs: NO_THUMBS, error: err.message, refreshing: false, staleReason: null }
      })
    }
  }, [limit])

  const reload = useCallback(() => {
    setState((s) => (s.status === 'ready' ? s : { ...s, status: 'loading' }))
    void load()
  }, [load])

  useEffect(() => {
    const first = setTimeout(() => void load(), 0)
    const onOnline = () => void load()
    const token = seq
    window.addEventListener('online', onOnline)
    return () => {
      clearTimeout(first)
      token.current++
      window.removeEventListener('online', onOnline)
    }
  }, [load])

  return { ...state, reload }
}
