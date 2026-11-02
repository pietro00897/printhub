import { useState } from 'react'
import { Field, TextInput, buttonCls, inputCls } from '../ui/fields'
import { LayersMark } from '../ui/icons'
import { loginErrorMessage } from './loginError'

export function LoginScreen({ signIn }: { signIn: (email: string, password: string) => Promise<void> }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  return (
    <div className="grid min-h-dvh place-items-center bg-zinc-50 p-4 text-zinc-900 dark:bg-graphite-deep dark:text-zinc-100">
      <main className="w-full max-w-sm space-y-6 rounded-2xl border border-zinc-300 bg-white p-6 shadow-sm sm:p-8 dark:border-zinc-700 dark:bg-zinc-900">
        <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight [font-stretch:118%]">
          <span className="grid size-9 place-items-center rounded-lg bg-graphite">
            <LayersMark size={22} />
          </span>
          PrintHub
        </h1>
        <form
          className="space-y-4"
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
          {error && <p role="alert" className="text-sm text-red-700 dark:text-danger">{error}</p>}
          <button className={`${buttonCls} w-full`} disabled={busy}>Entrar</button>
        </form>
      </main>
    </div>
  )
}
