import { useState } from 'react'
import { Field, TextInput, buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { LayersMark } from '../ui/icons'
import { loginErrorMessage } from './loginError'
import { PrivacyLink } from '../legal/PrivacyLink'

export type SignUpResult = 'signed-in' | 'confirm-email'

export function LoginScreen({
  signIn,
  signUp,
  signInWithGoogle,
  initialError,
}: {
  signIn: (email: string, password: string) => Promise<void>
  /** Sem esta função, a tela fica só com "Entrar". */
  signUp?: (email: string, password: string) => Promise<SignUpResult>
  signInWithGoogle?: () => Promise<void>
  /** Erro que voltou do navegador (login com Google ou link de confirmação). */
  initialError?: string | null
}) {
  const [mode, setMode] = useState<'entrar' | 'criar'>('entrar')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const creating = mode === 'criar'
  const shownError = error ?? initialError ?? null

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await action()
    } catch (err) {
      setError(loginErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid min-h-dvh place-items-center bg-zinc-50 p-4 text-zinc-900 dark:bg-graphite-deep dark:text-zinc-100">
      <main className="w-full max-w-sm space-y-6 rounded-2xl border border-zinc-300 bg-white p-6 shadow-sm sm:p-8 dark:border-zinc-700 dark:bg-zinc-900">
        <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight [font-stretch:118%]">
          <span className="grid size-9 place-items-center rounded-lg bg-graphite">
            <LayersMark size={22} />
          </span>
          PrintHub
        </h1>
        {signInWithGoogle && (
          <>
            <button
              type="button"
              className={`${secondaryButtonCls} w-full`}
              disabled={busy}
              onClick={() => void run(signInWithGoogle)}
            >
              Continuar com Google
            </button>
            <p className="flex items-center gap-3 text-[13px] text-zinc-500 before:h-px before:flex-1 before:bg-zinc-300 after:h-px after:flex-1 after:bg-zinc-300 dark:before:bg-zinc-700 dark:after:bg-zinc-700">
              ou com e-mail
            </p>
          </>
        )}
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              if (creating && signUp) {
                if (password.length < 8) throw Object.assign(new Error('Password should be at least 8 characters'), { code: 'weak_password' })
                const r = await signUp(email.trim(), password)
                if (r === 'confirm-email') {
                  setNotice('Confira seu e-mail: mandamos um link para confirmar a conta. Se você já tem conta com esse e-mail, é só entrar.')
                  setMode('entrar')
                }
              } else {
                await signIn(email.trim(), password)
              }
            })
          }}
        >
          <TextInput label="E-mail" type="email" autoComplete="email" autoCapitalize="none" value={email} onChange={setEmail} />
          <Field label={creating ? 'Senha (mínimo 8 caracteres)' : 'Senha'}>
            <input
              type="password"
              autoComplete={creating ? 'new-password' : 'current-password'}
              className={inputCls}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          {shownError && <p role="alert" className="text-sm text-danger">{shownError}</p>}
          {notice && <p role="status" className="text-sm text-zinc-600 dark:text-zinc-300">{notice}</p>}
          <button className={`${buttonCls} w-full`} disabled={busy}>{creating ? 'Criar conta' : 'Entrar'}</button>
        </form>
        {signUp && (
          <p className="text-center text-sm text-zinc-600 dark:text-zinc-300">
            {creating ? 'Já tem conta? ' : 'Ainda não tem conta? '}
            <button
              type="button"
              className="font-semibold underline underline-offset-2"
              onClick={() => {
                setMode(creating ? 'entrar' : 'criar')
                setError(null)
                setNotice(null)
              }}
            >
              {creating ? 'Entrar' : 'Criar conta'}
            </button>
          </p>
        )}
        <p className="text-center text-[12.5px] text-zinc-500">
          <PrivacyLink />
        </p>
      </main>
    </div>
  )
}
