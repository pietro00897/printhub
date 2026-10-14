import { parseToolpath, type Toolpath } from './toolpath'

interface Opts { latin1?: boolean; maxSegments?: number }

function parseMain(data: ArrayBuffer, opts: Opts): Toolpath {
  const text = new TextDecoder(opts.latin1 ? 'latin1' : 'utf-8').decode(data)
  return parseToolpath(text, opts.maxSegments)
}

// Usa Web Worker; se não houver ou falhar, parseia na thread principal.
export function loadToolpath(data: ArrayBuffer, opts: Opts = {}): Promise<Toolpath> {
  if (typeof Worker === 'undefined') {
    return Promise.resolve().then(() => parseMain(data, opts))
  }
  return new Promise<Toolpath>((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('./toolpath.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      try { resolve(parseMain(data, opts)) } catch (err) { reject(err) }
      return
    }
    const fallback = () => {
      worker.terminate()
      try { resolve(parseMain(data, opts)) } catch (err) { reject(err) }
    }
    worker.onmessage = (e: MessageEvent<Toolpath>) => {
      worker.terminate()
      resolve(e.data)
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
}
