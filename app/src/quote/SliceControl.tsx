import { useEffect, useId, useRef, useState } from 'react'
import type { BlockerLink, SliceState } from './useSliceJobs'

export const LINK_BTN_CLS =
  'inline-flex min-h-11 items-center rounded text-[13.5px] font-semibold text-orange-700 hover:underline disabled:opacity-40 dark:text-orange-300'

const QUEUE_WARN_MS = 60_000
const pecas = (n: number) => `${n} ${n === 1 ? 'peça' : 'peças'}`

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

/** Dados do item de várias peças ("Fatiar a mesa"); ausente no item de um arquivo. */
export interface SliceMulti {
  parts: number
  itemName: string
  printerName: string
}

/** Link do aviso de perfis; abre a Config em nova aba para não perder a mesa. */
export function ConfigLink({ link }: { link: BlockerLink }) {
  return (
    <a href={link.href} target="_blank" rel="noopener" aria-label={link.ariaLabel} className={`${LINK_BTN_CLS} no-underline hover:underline`}>
      {link.label} <span aria-hidden="true">&nbsp;↗</span>
    </a>
  )
}

export function SliceControl({
  state,
  blocker,
  blockerLink,
  describedById,
  multi,
  onStart,
  onCancel,
  onSeparate,
}: {
  state?: SliceState
  blocker: string | null
  /** Link "Escolher/Trocar em Config" depois do motivo (ignorado com describedById: o link vai junto do motivo externo). */
  blockerLink?: BlockerLink | null
  /** Quando o motivo ja aparece em outro lugar (janela de importar), o botao so aponta para ele. */
  describedById?: string
  multi?: SliceMulti
  onStart: () => void
  onCancel: () => void
  /** Só para a mesa: "Separar em itens" quando as peças não cabem. */
  onSeparate?: () => void
}) {
  const blockerId = useId()
  const status = state?.status
  const now = useNow(status === 'running' || status === 'queued')
  const startRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const retryRef = useRef<HTMLButtonElement>(null)
  const doneRef = useRef<HTMLSpanElement>(null)
  /** O foco só volta sozinho quando a própria pessoa acionou o controle. */
  const refocus = useRef(false)

  useEffect(() => {
    if (!refocus.current) return
    if (status === 'queued' || status === 'running') cancelRef.current?.focus()
    else if (status === 'done') {
      doneRef.current?.focus()
      refocus.current = false
    } else if (status === 'failed') {
      retryRef.current?.focus()
      refocus.current = false
    } else if (status === undefined) {
      startRef.current?.focus()
      refocus.current = false
    }
  }, [status])

  const start = () => {
    refocus.current = true
    onStart()
  }
  const cancel = () => {
    refocus.current = true
    onCancel()
  }

  if (state?.status === 'sending') return <button type="button" disabled className={LINK_BTN_CLS}>Enviando…</button>
  if (state?.status === 'queued' || state?.status === 'running') {
    const who = state.status === 'running' ? ` no ${state.agentName}` : ''
    const base = state.status === 'queued' ? 'Na fila (aguardando agente)' : multi ? `Fatiando ${pecas(multi.parts)}${who}…` : `Fatiando${who}…`
    const warn = state.status === 'queued' && state.since !== undefined && now - state.since >= QUEUE_WARN_MS
    return (
      <span className="inline-flex flex-wrap items-center gap-x-3">
        {state.status === 'running' ? (
          <>
            <span role="status" className="sr-only">{base}</span>
            <span aria-hidden="true" className="text-[13px]">{base} {elapsed(now - state.since)}</span>
          </>
        ) : (
          <span role="status" className="text-[13px]">{base}</span>
        )}
        {warn && <span role="status" className="text-[12.5px] text-amber-900 dark:text-amber-200">Nenhum agente pegou o trabalho ainda. Confira se o agente está ligado.</span>}
        <button ref={cancelRef} type="button" className={LINK_BTN_CLS} onClick={cancel}>Cancelar</button>
      </span>
    )
  }
  if (state?.status === 'done') {
    return (
      <span ref={doneRef} tabIndex={-1} role="status" className="text-[13px] outline-none">
        {multi ? `Peso e tempo da mesa com ${pecas(multi.parts)}, pelo fatiamento.` : 'Peso e tempo atualizados pelo fatiamento.'}
      </span>
    )
  }
  const doesNotFit = !!multi && state?.status === 'failed' && state.message.startsWith('nao-cabe:')
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3">
      {doesNotFit && multi && (
        <span role="alert" className="text-sm text-red-700 dark:text-red-400">
          As {pecas(multi.parts)} não cabem numa mesa da {multi.printerName}. Separe em itens ou escolha outra impressora.
        </span>
      )}
      {state?.status === 'failed' && !doesNotFit && <span role="alert" className="text-sm text-red-700 dark:text-red-400">O fatiamento falhou: {state.message}.</span>}
      <button
        ref={state?.status === 'failed' ? retryRef : startRef}
        type="button"
        className={LINK_BTN_CLS}
        disabled={!!blocker}
        aria-label={multi ? (state?.status === 'failed' ? `Tentar de novo: fatiar a mesa de ${multi.itemName}` : `Fatiar a mesa de ${multi.itemName} (${pecas(multi.parts)})`) : undefined}
        aria-describedby={blocker ? (describedById ?? blockerId) : undefined}
        onClick={start}
      >
        {state?.status === 'failed' ? 'Tentar de novo' : multi ? 'Fatiar a mesa' : 'Fatiar no agente'}
      </button>
      {doesNotFit && onSeparate && <button type="button" className={LINK_BTN_CLS} onClick={onSeparate}>Separar em itens</button>}
      {blocker && !describedById && <span id={blockerId} className="text-[12.5px] text-amber-900 dark:text-amber-200">{blocker}</span>}
      {blocker && !describedById && blockerLink && <ConfigLink link={blockerLink} />}
    </span>
  )
}
