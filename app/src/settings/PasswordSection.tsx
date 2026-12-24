import { useState } from 'react'
import { friendlyError } from '../cloud/friendlyError'
import { Field, buttonCls, inputCls } from '../ui/fields'
import { SectionTitle } from '../ui/layout'

export function PasswordSection({ changePassword, recovering = false }: { changePassword: (password: string) => Promise<void>; recovering?: boolean }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const tooShort = password.length > 0 && password.length < 8
  const mismatch = confirm.length > 0 && password !== confirm
  const canSave = password.length >= 8 && password === confirm && !busy

  return (
    <section className="space-y-4 border-t border-zinc-300 pt-8 dark:border-zinc-700">
      <SectionTitle>Trocar senha</SectionTitle>
      {recovering && <p role="status" className="text-sm text-amber-900 dark:text-amber-200">Você entrou pelo link de recuperação. Crie sua senha nova aqui.</p>}
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!canSave) return
          setBusy(true)
          setMsg(null)
          try {
            await changePassword(password)
            setPassword('')
            setConfirm('')
            setMsg({ ok: true, text: 'Senha alterada.' })
          } catch (err) {
            setMsg({ ok: false, text: friendlyError(err, { fallback: 'Não foi possível trocar a senha. Tente de novo em instantes.' }) })
          } finally {
            setBusy(false)
          }
        }}
      >
        <Field label="Nova senha">
          <input type="password" autoComplete="new-password" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label="Repita a nova senha">
          <input type="password" autoComplete="new-password" className={inputCls} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        {tooShort && <p className="text-sm text-amber-900 dark:text-amber-200">Use pelo menos 8 caracteres.</p>}
        {mismatch && <p className="text-sm text-amber-900 dark:text-amber-200">As senhas não conferem.</p>}
        {msg && <p role="status" className={`text-sm ${msg.ok ? 'text-green-800 dark:text-green-300' : 'text-danger'}`}>{msg.text}</p>}
        <button className={buttonCls} disabled={!canSave}>Trocar senha</button>
      </form>
    </section>
  )
}
