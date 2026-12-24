import { friendlyError } from '../cloud/friendlyError'
import { useState } from 'react'
import { Field, inputCls, secondaryButtonCls } from '../ui/fields'
import { SectionTitle } from '../ui/layout'
import { PrivacyLink } from '../legal/PrivacyLink'

export const CONFIRM_WORD = 'EXCLUIR'

const dangerButtonCls =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-danger px-4 text-sm font-semibold text-white disabled:opacity-50'

export function DeleteAccountSection({ deleteAccount }: { deleteAccount: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canDelete = typed.trim() === CONFIRM_WORD && !busy

  return (
    <section className="space-y-4 border-t border-zinc-300 pt-8 dark:border-zinc-700">
      <SectionTitle>Conta e privacidade</SectionTitle>
      <p className="text-sm text-zinc-600 dark:text-zinc-300">
        Veja o que o PrintHub guarda na sua conta na <PrivacyLink />.
      </p>
      {!open ? (
        <button type="button" className={secondaryButtonCls} onClick={() => setOpen(true)}>
          Excluir minha conta
        </button>
      ) : (
        <form
          className="space-y-3 rounded-xl border border-danger p-4"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!canDelete) return
            setBusy(true)
            setError(null)
            try {
              await deleteAccount()
            } catch (err) {
              setError(friendlyError(err, { fallback: 'Não foi possível excluir a conta agora. Tente de novo.' }))
              setBusy(false)
            }
          }}
        >
          <p className="text-sm">
            Isso apaga para sempre sua conta, seus orçamentos, clientes, estoque, impressoras, arquivos e PDFs
            compartilhados. Não dá para desfazer.
          </p>
          <Field label={`Digite ${CONFIRM_WORD} para confirmar`}>
            <input className={inputCls} value={typed} autoComplete="off" autoCapitalize="characters" onChange={(e) => setTyped(e.target.value)} />
          </Field>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button className={dangerButtonCls} disabled={!canDelete}>{busy ? 'Excluindo…' : 'Excluir conta para sempre'}</button>
            <button
              type="button"
              className={secondaryButtonCls}
              disabled={busy}
              onClick={() => {
                setOpen(false)
                setTyped('')
                setError(null)
              }}
            >
              Cancelar
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
