import { useEffect, useState } from 'react'
import { supabase } from '../cloud/supabase'

export const VIEWING_MS = 10_000

export interface LiveFrame {
  /** data:image/jpeg;base64,… */
  src: string
  /** Epoch ms de quando o quadro foi capturado. */
  at: number
}

/**
 * Fotos ao vivo via broadcast privado `printer:<id>`. Avisa `viewing` a cada 10 s enquanto `enabled`
 * e devolve o último `frame`. Sai do canal ao desmontar ou desabilitar.
 */
export function useLiveSnapshots(printerId: string | undefined, enabled: boolean): LiveFrame | null {
  const [state, setState] = useState<{ printerId: string; frame: LiveFrame } | null>(null)

  useEffect(() => {
    if (!printerId || !enabled) return
    let active = true
    const channel = supabase.channel(`printer:${printerId}`, { config: { private: true } })
    const ping = () => {
      void channel.send({ type: 'broadcast', event: 'viewing', payload: { at: Date.now() } })
    }
    channel
      .on('broadcast', { event: 'frame' }, (msg: { payload?: { jpegBase64?: string; at?: number | string } }) => {
        const p = msg.payload
        if (!active || !p?.jpegBase64) return
        const at = typeof p.at === 'number' ? p.at : p.at ? Date.parse(p.at) : Date.now()
        setState({ printerId, frame: { src: `data:image/jpeg;base64,${p.jpegBase64}`, at: Number.isFinite(at) ? at : Date.now() } })
      })
      .subscribe((status: string) => {
        if (status === 'SUBSCRIBED' && active) ping()
      })
    const timer = setInterval(ping, VIEWING_MS)
    return () => {
      active = false
      clearInterval(timer)
      void supabase.removeChannel(channel)
    }
  }, [printerId, enabled])

  return state && state.printerId === printerId ? state.frame : null
}
