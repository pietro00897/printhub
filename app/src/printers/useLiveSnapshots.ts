import { useEffect, useState } from 'react'
import { supabase } from '../cloud/supabase'

export const VIEWING_MS = 10_000

export interface LiveFrame {
  /** data:image/jpeg;base64,… */
  src: string
  /** Epoch ms de quando o quadro foi capturado. */
  at: number
}

interface FramePayload {
  jpegBase64?: string
  at?: number | string
}

interface Listener {
  onFrame(p: FramePayload | undefined): void
  onReady(): void
}

interface Shared {
  channel: ReturnType<typeof supabase.channel>
  refs: number
  ready: boolean
  listeners: Set<Listener>
}

/**
 * O nome do canal do supabase-js é o próprio tópico, e o agente escuta exatamente esse tópico:
 * não dá para usar nome único por assinatura. Em vez disso, todos os usos do mesmo tópico dividem um canal
 * (contado por referências) e ele só é removido quando o último sai.
 */
const shared = new Map<string, Shared>()

function join(topic: string, l: Listener): { send(): void; ready(): boolean; leave(): void } {
  let s = shared.get(topic)
  if (!s) {
    const entry: Shared = { channel: supabase.channel(topic, { config: { private: true } }), refs: 0, ready: false, listeners: new Set() }
    entry.channel
      .on('broadcast', { event: 'frame' }, (msg: { payload?: FramePayload }) => entry.listeners.forEach((x) => x.onFrame(msg.payload)))
      .subscribe((status: string) => {
        if (status === 'SUBSCRIBED') {
          entry.ready = true
          entry.listeners.forEach((x) => x.onReady())
        }
      })
    shared.set(topic, entry)
    s = entry
  }
  const entry = s
  entry.refs++
  entry.listeners.add(l)
  let left = false
  return {
    ready: () => entry.ready,
    send: () => {
      void entry.channel.send({ type: 'broadcast', event: 'viewing', payload: { at: Date.now() } })
    },
    leave: () => {
      if (left) return
      left = true
      entry.listeners.delete(l)
      if (--entry.refs === 0) {
        shared.delete(topic)
        void supabase.removeChannel(entry.channel)
      }
    },
  }
}

/**
 * Fotos ao vivo via broadcast privado `printer:<uid>:<id>`. Avisa `viewing` a cada 10 s enquanto `enabled`
 * e devolve o último `frame`. Sai do canal ao desmontar ou desabilitar.
 */
export function useLiveSnapshots(printerId: string | undefined, enabled: boolean): LiveFrame | null {
  const [state, setState] = useState<{ printerId: string; frame: LiveFrame } | null>(null)

  useEffect(() => {
    if (!printerId || !enabled) return
    let active = true
    let leave: (() => void) | null = null
    let timer: ReturnType<typeof setInterval> | null = null
    supabase.auth
      .getSession()
      .then(({ data }) => {
        const uid = data.session?.user.id
        if (!active || !uid) return
        const handle = join(`printer:${uid}:${printerId}`, {
          onFrame: (p) => {
            if (!active || !p?.jpegBase64) return
            const at = typeof p.at === 'number' ? p.at : p.at ? Date.parse(p.at) : Date.now()
            setState({ printerId, frame: { src: `data:image/jpeg;base64,${p.jpegBase64}`, at: Number.isFinite(at) ? at : Date.now() } })
          },
          onReady: () => {
            if (active) handle.send()
          },
        })
        leave = handle.leave
        if (handle.ready()) handle.send() // canal já aberto por outro uso
        timer = setInterval(handle.send, VIEWING_MS)
      })
      .catch(() => {})
    return () => {
      active = false
      if (timer) clearInterval(timer)
      leave?.()
    }
  }, [printerId, enabled])

  return state && state.printerId === printerId ? state.frame : null
}
