import { useEffect, useId, useState } from 'react'
import type { SliceState } from './useSliceJobs'

export const LINK_BTN_CLS =
  'inline-flex min-h-11 items-center rounded text-[13.5px] font-semibold text-orange-700 hover:underline disabled:opacity-40 dark:text-orange-300'

const elapsed = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [active])
  return now
}

export function SliceControl({
  state,
  blocker,
  describedById,
  onStart,
  onCancel,
}: {
  state?: SliceState
  blocker: string | null
  /** Quando o motivo ja aparece em outro lugar (janela de importar), o botao so aponta para ele. */
  describedById?: string
  onStart: () => void
  onCancel: () => void
}) {
  const blockerId = useId()
  const running = state?.status === 'running'
  const now = useNow(running)

  if (state?.status === 'sending') return <button type="button" disabled className={LINK_BTN_CLS}>Enviando…</button>
  if (state?.status === 'queued' || state?.status === 'running') {
    const text = state.status === 'queued' ? 'Na fila (aguardando agente)' : `Fatiando no ${state.agentName}… ${elapsed(now - state.since)}`
    return (
      <span className="inline-flex flex-wrap items-center gap-x-3">
        <span role="status" className="text-[13px]">{text}</span>
        <button type="button" className={LINK_BTN_CLS} onClick={onCancel}>Cancelar</button>
      </span>
    )
  }
  if (state?.status === 'done') return <span role="status" className="text-[13px]">Peso e tempo atualizados pelo fatiamento.</span>
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3">
      {state?.status === 'failed' && <span role="alert" className="text-sm text-red-700 dark:text-red-400">O fatiamento falhou: {state.message}.</span>}
      <button type="button" className={LINK_BTN_CLS} disabled={!!blocker} aria-describedby={blocker ? (describedById ?? blockerId) : undefined} onClick={onStart}>
        {state?.status === 'failed' ? 'Tentar de novo' : 'Fatiar no agente'}
      </button>
      {blocker && !describedById && <span id={blockerId} className="text-[12.5px] text-amber-900 dark:text-amber-200">{blocker}</span>}
    </span>
  )
}
