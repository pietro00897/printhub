import { parseToolpath } from './toolpath'

interface Req { buffer: ArrayBuffer; maxSegments?: number; latin1?: boolean }

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<Req>) => void) | null
  postMessage(msg: unknown, transfer: Transferable[]): void
}

ctx.onmessage = (e) => {
  const { buffer, maxSegments, latin1 } = e.data
  const text = new TextDecoder(latin1 ? 'latin1' : 'utf-8').decode(buffer)
  const toolpath = parseToolpath(text, maxSegments)
  ctx.postMessage(toolpath, [toolpath.positions.buffer])
}
