import { useId, useState } from 'react'
import { Modal } from '../ui/Modal'
import { CloseIcon } from '../ui/icons'
import { buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import type { FeedbackContext, FeedbackInput, FeedbackKind, SendResult } from './feedbackClient'

const KINDS: { value: FeedbackKind; label: string }[] = [
  { value: 'problema', label: 'Problema' },
  { value: 'ideia', label: 'Ideia' },
  { value: 'outro', label: 'Outro' },
]

export function FeedbackDialog({
  onClose,
  send,
  details,
}: {
  onClose: () => void
  send: (input: FeedbackInput) => Promise<SendResult>
  /** O que vai junto quando "Mandar detalhes técnicos" está marcado, para a pessoa conferir. */
  details: () => FeedbackContext
}) {
  const titleId = useId()
  const [kind, setKind] = useState<FeedbackKind>('problema')
  const [message, setMessage] = useState('')
  const [includeDetails, setIncludeDetails] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<SendResult | null>(null)
  const [preview] = useState(details)

  if (done) {
    return (
      <Modal labelledBy={titleId} onClose={onClose} className="md:w-[min(520px,calc(100vw-64px))]">
        <div className="space-y-4 px-4 py-6">
          <h2 id={titleId} className="text-lg font-[650]">{done === 'sent' ? 'Recebido, obrigado!' : 'Guardado para enviar'}</h2>
          <p role="status" className="text-zinc-600 dark:text-zinc-300">
            {done === 'sent'
              ? 'Sua mensagem chegou para quem cuida do PrintHub.'
              : 'Você está sem internet. A mensagem fica guardada neste aparelho e vai assim que a conexão voltar.'}
          </p>
          <button type="button" className={`${buttonCls} w-full`} onClick={onClose}>Fechar</button>
        </div>
      </Modal>
    )
  }

  return (
    <Modal labelledBy={titleId} onClose={onClose} className="md:w-[min(560px,calc(100vw-64px))]">
      <div className="flex items-center gap-3 border-b border-zinc-300 px-4 py-3 dark:border-zinc-700">
        <h2 id={titleId} className="min-w-0 flex-1 text-lg font-[650] [font-stretch:108%]">Reportar problema ou ideia</h2>
        <button type="button" aria-label="Fechar janela" className={`${secondaryButtonCls} size-11 px-0`} onClick={onClose}><CloseIcon /></button>
      </div>
      <form
        className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!message.trim()) {
            setError('Escreva o que aconteceu.')
            return
          }
          setBusy(true)
          setError(null)
          try {
            setDone(await send({ kind, message, includeDetails }))
          } catch (err) {
            setError((err as Error)?.message || 'Não foi possível enviar agora.')
          } finally {
            setBusy(false)
          }
        }}
      >
        <fieldset className="flex gap-2">
          <legend className="mb-1 text-[13px] font-medium text-zinc-500">Tipo</legend>
          {KINDS.map((k) => (
            <label key={k.value} className={`${secondaryButtonCls} min-h-10 flex-1 cursor-pointer ${kind === k.value ? 'border-orange-300 bg-orange-300/15' : ''}`}>
              <input type="radio" name="feedback-kind" value={k.value} className="sr-only" checked={kind === k.value} onChange={() => setKind(k.value)} />
              {k.label}
            </label>
          ))}
        </fieldset>
        <label className="block space-y-1">
          <span className="text-[13px] font-medium text-zinc-500">{kind === 'problema' ? 'O que aconteceu?' : 'Sua mensagem'}</span>
          <textarea
            className={`${inputCls} min-h-32`}
            maxLength={4000}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={kind === 'problema' ? 'Ex.: cliquei em Gerar PDF e nada aconteceu.' : ''}
          />
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 size-4" checked={includeDetails} onChange={(e) => setIncludeDetails(e.target.checked)} />
          <span>Mandar detalhes técnicos (versão do app, aparelho, tela aberta e últimos erros). Não vai senha, e-mail nem dado de clientes.</span>
        </label>
        {includeDetails && (
          <details className="text-sm text-zinc-500">
            <summary className="cursor-pointer">Ver o que vai junto</summary>
            <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-zinc-100 p-2 text-xs whitespace-pre-wrap dark:bg-zinc-800">{JSON.stringify(preview, null, 2)}</pre>
          </details>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <button className={`${buttonCls} w-full`} disabled={busy}>{busy ? 'Enviando…' : 'Enviar'}</button>
      </form>
    </Modal>
  )
}
