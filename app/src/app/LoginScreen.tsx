import { useState } from 'react'
import { Field, TextInput, buttonCls, inputCls } from '../ui/fields'
import { loginErrorMessage } from './loginError'

export function LoginScreen({ signIn }: { signIn: (email: string, password: string) => Promise<void> }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  return (
    <main className="mx-auto max-w-sm space-y-4 p-6">
      <h1 className="text-2xl font-bold">PrintHub</h1>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError(null)
          try {
            await signIn(email.trim(), password)
          } catch (err) {
            setError(loginErrorMessage(err))
          } finally {
            setBusy(false)
          }
        }}
      >
        <TextInput label="E-mail" type="email" autoComplete="email" autoCapitalize="none" value={email} onChange={setEmail} />
        <Field label="Senha">
          <input type="password" autoComplete="current-password" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button className={buttonCls} disabled={busy}>Entrar</button>
      </form>
    </main>
  )
}
