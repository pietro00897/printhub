import { parseToolpath, type Toolpath } from './toolpath'

interface Opts { latin1?: boolean; maxSegments?: number }

export interface ToolpathLoad {
  promise: Promise<Toolpath>
  // Encerra o worker; a promise nunca resolve nem rejeita depois disso.
  cancel: () => void
}

function parseMain(data: ArrayBuffer, opts: Opts): Toolpath {
  const text = new TextDecoder(opts.latin1 ? 'latin1' : 'utf-8').decode(data)
  return parseToolpath(text, opts.maxSegments)
}

// Usa Web Worker; se não houver ou falhar, parseia na thread principal (exceto se cancelado).
export function loadToolpath(data: ArrayBuffer, opts: Opts = {}): ToolpathLoad {
  let cancelled = false
  let worker: Worker | null = null
  const cancel = () => {
    cancelled = true
    worker?.terminate()
    worker = null
  }
  const promise = new Promise<Toolpath>((resolve, reject) => {
    if (typeof Worker === 'undefined') {
      Promise.resolve().then(() => {
        if (cancelled) return
        try { resolve(parseMain(data, opts)) } catch (err) { reject(err) }
      })
      return
    }
    const fallback = () => {
      worker?.terminate()
      worker = null
      if (cancelled) return
      try { resolve(parseMain(data, opts)) } catch (err) { reject(err) }
    }
    try {
      worker = new Worker(new URL('./toolpath.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      fallback()
      return
    }
    worker.onmessage = (e: MessageEvent<Toolpath>) => {
      worker?.terminate()
      worker = null
      if (!cancelled) resolve(e.data)
    }
    worker.onerror = fallback
    worker.onmessageerror = fallback
    try {
      // cópia: se o worker falhar ainda temos o buffer original para o fallback
      const copy = data.slice(0)
      worker.postMessage({ buffer: copy, maxSegments: opts.maxSegments, latin1: !!opts.latin1 }, [copy])
    } catch {
      fallback()
    }
  })
  return { promise, cancel }
}
