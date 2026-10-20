import { useState } from 'react'
import { Field, buttonCls, inputCls } from '../ui/fields'

export function PasswordSection({ changePassword }: { changePassword: (password: string) => Promise<void> }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const tooShort = password.length > 0 && password.length < 8
  const mismatch = confirm.length > 0 && password !== confirm
  const canSave = password.length >= 8 && password === confirm && !busy

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold">Trocar senha</h2>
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
            setMsg({ ok: false, text: `Não foi possível trocar a senha: ${(err as Error)?.message ?? 'erro desconhecido'}` })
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
        {tooShort && <p className="text-sm text-amber-600">Use pelo menos 8 caracteres.</p>}
        {mismatch && <p className="text-sm text-amber-600">As senhas não conferem.</p>}
        {msg && <p role="status" className={`text-sm ${msg.ok ? 'text-green-600' : 'text-red-600'}`}>{msg.text}</p>}
        <button className={buttonCls} disabled={!canSave}>Trocar senha</button>
      </form>
    </section>
  )
}
