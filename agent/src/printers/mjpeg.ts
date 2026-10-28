import type { FetchFn } from './types'

const MAX_FRAME_BYTES = 2 * 1024 * 1024

/** Lê o primeiro frame JPEG de um stream MJPEG e fecha a conexão. null se não houver frame no prazo. */
export async function readMjpegFrame(url: string, doFetch: FetchFn, timeoutMs: number): Promise<Buffer | null> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await doFetch(url, { signal: ctl.signal })
    if (!res.ok || !res.body) return null
    const reader = res.body.getReader()
    let buf = Buffer.alloc(0)
    for (;;) {
      const { done, value } = await reader.read()
      if (value) buf = Buffer.concat([buf, value])
      const start = buf.indexOf(Buffer.from([0xff, 0xd8]))
      if (start >= 0) {
        const end = buf.indexOf(Buffer.from([0xff, 0xd9]), start + 2)
        if (end >= 0) {
          void reader.cancel().catch(() => {})
          return Buffer.from(buf.subarray(start, end + 2))
        }
      }
      if (done || buf.length > MAX_FRAME_BYTES) return null
    }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    ctl.abort()
  }
}
