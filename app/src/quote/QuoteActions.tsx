import { friendlyError } from './friendlyError'
import { useEffect, useId, useRef, useState } from 'react'
import { dismissClientOffer, useClientOffer } from '../clients/clientOffer'
import { phoneProblem } from '../clients/phone'
import type { Quote, QuoteStatus } from '../domain/types'
import { ChunkLoadError } from '../platform/loadChunk'
import { clearSentQuestion, useSentQuestion } from '../share/sentQuestion'
import { FileIcon, WhatsAppIcon } from '../ui/icons'
import { buttonCls } from '../ui/fields'
import { SupportNudge } from '../support/SupportNudge'
import { canAnimate, EASE_OUT, flashUntil, prefersReducedMotion } from './motion'

type Handler = () => Promise<void>

const SAVED_MS = 1800
const PDF_LOAD_ERROR = 'Não foi possível gerar o PDF. Verifique a conexão e tente de novo.'

type Action = 'save' | 'whatsapp' | 'pdf' | 'download' | 'duplicate' | 'project' | 'sent' | 'status' | 'client'

/** Espera mínima antes de perguntar "Você enviou?" (o WhatsApp ainda está abrindo). */
export const ASK_SENT_DELAY_MS = 600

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

/**
 * Pergunta "Você enviou?" só depois de a pessoa voltar para o app (o WhatsApp abre por cima)
 * ou, se o app nem saiu da tela, logo depois de abrir.
 */
function useAskReady(at: number | null): boolean {
  const [readyAt, setReadyAt] = useState<number | null>(null)
  useEffect(() => {
    if (at === null) return
    const show = () => {
      if (document.visibilityState !== 'hidden' && Date.now() - at >= ASK_SENT_DELAY_MS) setReadyAt(at)
    }
    // O timer pode disparar 1 ms antes do que Date.now() mede: confiar no próprio atraso, senão a pergunta
    // só apareceria quando a pessoa saísse e voltasse ao app.
    const timer = setTimeout(() => { if (document.visibilityState !== 'hidden') setReadyAt(at) }, Math.max(0, ASK_SENT_DELAY_MS - (Date.now() - at)))
    document.addEventListener('visibilitychange', show)
    window.addEventListener('focus', show)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', show)
      window.removeEventListener('focus', show)
    }
  }, [at])
  return at !== null && readyAt === at
}

const plateFieldCls =
  'min-h-[42px] w-full min-w-0 rounded-lg border border-graphite-field bg-white/5 px-3 py-2 text-base text-graphite-ink transition-[border-color,box-shadow] duration-150 outline-none placeholder:text-graphite-muted hover:border-graphite-muted focus:border-orange-300 focus:ring-[3px] focus:ring-orange-300/30'

export function QuoteActions(props: {
  online: boolean
  frozen: boolean
  onSave: Handler
  onWhatsApp: Handler
  onPdf: Handler
  onDuplicate: Handler
  project?: { label: string; onClick: Handler }
  blocked?: string | null
  /** Orçamento já salvo (ausente no novo): status, pergunta "Você enviou?" e oferta de criar cliente. */
  quote?: Quote
  /** PDF gerado no aparelho (sem internet ou quando o envio para a nuvem falha). */
  onDownloadPdf?: Handler
  /** "Sim, enviei": congela como Enviado. */
  onMarkSent?: Handler
  /** "Cliente aprovou" / "Cliente recusou" (e desfazer). */
  onStatus?: (status: QuoteStatus) => Promise<void>
  /** "Criar cliente" com o nome do orçamento (e o WhatsApp, se digitado). */
  onCreateClient?: (phone: string) => Promise<void>
}) {
  const quote = props.quote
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

  // PDF que não subiu para a nuvem (sem ser falta do gerador): dá para baixar o gerado aqui.
  const [pdfFailed, setPdfFailed] = useState(false)
  const [phone, setPhone] = useState('')
  const phoneId = useId()
  const askId = useId()

  const question = useSentQuestion(quote?.id)
  const asking = useAskReady(question && quote?.status === 'draft' && props.onMarkSent ? question.at : null)
  const offered = useClientOffer(quote?.id) && !!quote?.customer.trim() && !quote.clientId && !!props.onCreateClient
  const phoneError = phoneProblem(phone)

  const run = (action: Action, fn: Handler, afterOk?: () => void) => async () => {
    setRunning(action)
    setError(null)
    if (action === 'pdf' || action === 'download') setPdfFailed(false)
    try {
      await fn()
      afterOk?.()
    } catch (e) {
      if (e instanceof ChunkLoadError && (action === 'pdf' || action === 'download')) setError(PDF_LOAD_ERROR)
      else {
        setError(friendlyError(e))
        if (action === 'pdf') setPdfFailed(true)
      }
    } finally {
      setRunning(null)
    }
  }
  const offlinePdf = !props.online && !!props.onDownloadPdf
  const status = quote?.status

  return (
    <div className="space-y-2">
      <div aria-live="polite">
        {asking && quote && props.onMarkSent && (
          <div role="group" aria-labelledby={askId} className="mb-2.5 space-y-2.5 rounded-xl border border-orange-300 p-3">
            <p id={askId} className="m-0 font-semibold text-graphite-ink">Você enviou o orçamento?</p>
            <p className="m-0 text-xs text-graphite-muted">Se enviou, os valores ficam congelados como Enviado. Se não, continua rascunho.</p>
            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" className={buttonCls} disabled={busy} onClick={run('sent', props.onMarkSent)}>Sim, enviei</button>
              <button type="button" className={secondaryCls} disabled={busy} onClick={() => clearSentQuestion(quote.id)}>Não enviei</button>
            </div>
          </div>
        )}
        {offered && quote && props.onCreateClient && (
          <div className="mb-2.5 space-y-2.5 rounded-xl border border-graphite-line p-3">
            <p className="m-0 text-sm text-graphite-ink"><b className="font-semibold">{quote.customer.trim()}</b> ainda não está em Clientes.</p>
            <label className="grid gap-1.5" htmlFor={phoneId}>
              <span className="text-[13px] font-medium text-graphite-muted">WhatsApp (opcional)</span>
              <input
                id={phoneId}
                className={plateFieldCls}
                type="tel"
                inputMode="tel"
                autoComplete="off"
                placeholder="(32) 99999-1234"
                value={phone}
                aria-invalid={phoneError ? true : undefined}
                aria-describedby={phoneError ? `${phoneId}-erro` : undefined}
                onChange={(e) => setPhone(e.target.value)}
              />
            </label>
            {phoneError && <p id={`${phoneId}-erro`} className="m-0 text-xs text-graphite-loss">{phoneError}</p>}
            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" className={secondaryCls} disabled={busy || !!phoneError} onClick={run('client', () => props.onCreateClient!(phone.trim()))}>Criar cliente</button>
              <button type="button" className={secondaryCls} disabled={busy} onClick={() => dismissClientOffer(quote.id, quote.customer)}>Agora não</button>
            </div>
          </div>
        )}
      </div>
      {status === 'sent' && props.onStatus && (
        <div className="grid grid-cols-2 gap-2.5">
          <button type="button" className={secondaryCls} disabled={busy} onClick={run('status', () => props.onStatus!('approved'))}>Cliente aprovou</button>
          <button type="button" className={secondaryCls} disabled={busy} onClick={run('status', () => props.onStatus!('rejected'))}>Cliente recusou</button>
        </div>
      )}
      {(status === 'approved' || status === 'rejected') && props.onStatus && (
        <p role="status" className="m-0 flex flex-wrap items-center gap-x-3 text-sm text-graphite-muted">
          <span className={status === 'approved' ? 'text-graphite-ok' : 'text-graphite-loss'}>
            {status === 'approved' ? 'Cliente aprovou.' : 'Cliente recusou.'}
          </span>
          {status === 'approved' && props.project?.label === 'Criar projeto' && <span>Próximo passo: criar o projeto.</span>}
          <button type="button" className="min-h-11 font-semibold text-orange-300 underline-offset-2 hover:underline" disabled={busy} onClick={run('status', () => props.onStatus!('sent'))}>Desfazer</button>
        </p>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        <button type="button" className={`${buttonCls} col-span-2`} disabled={busy || !!blocked} {...blockedProps} aria-busy={running === 'whatsapp' || undefined} onClick={run('whatsapp', props.onWhatsApp)}>
          <WhatsAppIcon />
          {running === 'whatsapp' ? 'Preparando envio…' : 'Enviar WhatsApp'}
        </button>
        <button
          type="button"
          className={`${secondaryCls} whitespace-nowrap`}
          disabled={busy || (!props.online && !offlinePdf) || !!blocked}
          {...blockedProps}
          aria-busy={running === 'pdf' || running === 'download' || undefined}
          aria-label={running === 'pdf' || running === 'download' ? 'Gerando PDF…' : undefined}
          onClick={offlinePdf ? run('download', props.onDownloadPdf!) : run('pdf', props.onPdf)}
        >
          <FileIcon size={17} />
          {/* "Gerando PDF…" não cabe em 1 linha a 360 px; o nome completo vai no aria-label */}
          {running === 'pdf' || running === 'download' ? 'Gerando…' : offlinePdf ? 'Baixar PDF' : 'PDF'}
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
        <p className="text-xs text-graphite-muted">
          {props.onDownloadPdf
            ? 'Offline: o WhatsApp vai só com o texto e o PDF é gerado aqui no aparelho. O link do PDF para o cliente só funciona com internet.'
            : 'Offline: o WhatsApp vai só com o texto. PDF e link ficam para quando houver internet.'}
        </p>
      )}
      {error && <p role="alert" className="text-sm text-graphite-loss">{error}</p>}
      {pdfFailed && props.onDownloadPdf && (
        <button type="button" className={`${secondaryCls} w-full`} disabled={busy || !!blocked} onClick={run('download', props.onDownloadPdf)}>
          Baixar PDF no aparelho
        </button>
      )}
      <SupportNudge />
    </div>
  )
}
