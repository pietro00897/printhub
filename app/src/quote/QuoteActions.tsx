import { useState } from 'react'
import { buttonCls, secondaryButtonCls } from '../ui/fields'

type Handler = () => Promise<void>

export function QuoteActions(props: { online: boolean; frozen: boolean; onSave: Handler; onWhatsApp: Handler; onPdf: Handler; onDuplicate: Handler; project?: { label: string; onClick: Handler } }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = (fn: Handler) => async () => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Algo deu errado.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonCls} disabled={busy} onClick={run(props.onWhatsApp)}>Enviar WhatsApp</button>
        <button type="button" className={secondaryButtonCls} disabled={busy || !props.online} onClick={run(props.onPdf)}>PDF</button>
        {props.frozen ? (
          <button type="button" className={secondaryButtonCls} disabled={busy} onClick={run(props.onDuplicate)}>Duplicar</button>
        ) : (
          <button type="button" className={secondaryButtonCls} disabled={busy} onClick={run(props.onSave)}>Salvar</button>
        )}
        {props.project && (
          <button type="button" className={secondaryButtonCls} disabled={busy} onClick={run(props.project.onClick)}>{props.project.label}</button>
        )}
      </div>
      {!props.online && (
        <p className="text-xs text-zinc-500">Offline: o WhatsApp vai só com o texto. PDF e link ficam para quando houver internet.</p>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </div>
  )
}
