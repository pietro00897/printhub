import { friendlyError } from './friendlyError'
import { useEffect, useId, useRef, useState } from 'react'
import { ChunkLoadError } from '../platform/loadChunk'
import { FileIcon, WhatsAppIcon } from '../ui/icons'
import { buttonCls } from '../ui/fields'
import { SupportNudge } from '../support/SupportNudge'
import { canAnimate, EASE_OUT, flashUntil, prefersReducedMotion } from './motion'

type Handler = () => Promise<void>

const SAVED_MS = 1800
const PDF_LOAD_ERROR = 'Não foi possível gerar o PDF. Verifique a conexão e tente de novo.'

type Action = 'save' | 'whatsapp' | 'pdf' | 'duplicate' | 'project'

// As ações moram dentro da placa grafite de preço, então os botões são escuros nos dois temas.
const secondaryCls =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] border border-graphite-line px-3.5 py-2.5 font-semibold text-graphite-ink transition-[background-color,border-color,transform] duration-150 hover:border-graphite-muted hover:bg-white/6 focus-visible:outline-orange-300 active:translate-y-px disabled:opacity-45'

function SavedCheck() {
  const path = useRef<SVGPathElement>(null)
  useEffect(() => {
    if (!canAnimate() || prefersReducedMotion()) return
    path.current?.animate([{ strokeDashoffset: 20 }, { strokeDashoffset: 0 }], { duration: 350, easing: EASE_OUT, fill: 'backwards' })
  }, [])
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path ref={path} d="m5 12.5 4.5 4.5L19 7.5" strokeDasharray="20" />
    </svg>
  )
}

export function QuoteActions(props: { online: boolean; frozen: boolean; onSave: Handler; onWhatsApp: Handler; onPdf: Handler; onDuplicate: Handler; project?: { label: string; onClick: Handler }; blocked?: string | null }) {
  const [running, setRunning] = useState<Action | null>(null)
  const busy = running !== null
  // Sem nada para cobrar ainda: salvar, enviar e gerar PDF ficam desligados, com o motivo embaixo.
  const blocked = props.blocked ?? null
  const blockedId = useId()
  const blockedProps = blocked ? { 'aria-describedby': blockedId } : {}
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(() => Date.now() < flashUntil())

  useEffect(() => {
    if (!saved) return
    const remaining = flashUntil() - Date.now()
    const wait = remaining > 0 ? remaining : SAVED_MS
    const timer = setTimeout(() => setSaved(false), wait)
    return () => clearTimeout(timer)
  }, [saved])

  const run = (action: Action, fn: Handler, afterOk?: () => void) => async () => {
    setRunning(action)
    setError(null)
    try {
      await fn()
      afterOk?.()
    } catch (e) {
      if (e instanceof ChunkLoadError && action === 'pdf') setError(PDF_LOAD_ERROR)
      else setError(friendlyError(e))
    } finally {
      setRunning(null)
    }
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2.5">
        <button type="button" className={`${buttonCls} col-span-2`} disabled={busy || !!blocked} {...blockedProps} aria-busy={running === 'whatsapp' || undefined} onClick={run('whatsapp', props.onWhatsApp)}>
          <WhatsAppIcon />
          {running === 'whatsapp' ? 'Preparando envio…' : 'Enviar WhatsApp'}
        </button>
        <button
          type="button"
          className={`${secondaryCls} whitespace-nowrap`}
          disabled={busy || !props.online || !!blocked}
          {...blockedProps}
          aria-busy={running === 'pdf' || undefined}
          aria-label={running === 'pdf' ? 'Gerando PDF…' : undefined}
          onClick={run('pdf', props.onPdf)}
        >
          <FileIcon size={17} />
          {/* "Gerando PDF…" não cabe em 1 linha a 360 px; o nome completo vai no aria-label */}
          {running === 'pdf' ? 'Gerando…' : 'PDF'}
        </button>
        {props.frozen ? (
          <button type="button" className={secondaryCls} disabled={busy} onClick={run('duplicate', props.onDuplicate)}>Duplicar</button>
        ) : (
          <button
            type="button"
            className={`${secondaryCls} ${saved ? 'border-success-strong text-graphite-ok' : ''}`}
            disabled={busy || !!blocked}
            {...blockedProps}
            onClick={run('save', props.onSave, () => setSaved(true))}
          >
            {saved ? (
              <>
                <SavedCheck />
                Salvo
              </>
            ) : (
              'Salvar'
            )}
          </button>
        )}
        {props.project && (
          <button type="button" className={`${secondaryCls} col-span-2`} disabled={busy} onClick={run('project', props.project.onClick)}>{props.project.label}</button>
        )}
      </div>
      {blocked && <p id={blockedId} className="text-xs text-graphite-muted">{blocked}</p>}
      {!props.online && (
        <p className="text-xs text-graphite-muted">Offline: o WhatsApp vai só com o texto. PDF e link ficam para quando houver internet.</p>
      )}
      {error && <p role="alert" className="text-sm text-graphite-loss">{error}</p>}
      <SupportNudge />
    </div>
  )
}
